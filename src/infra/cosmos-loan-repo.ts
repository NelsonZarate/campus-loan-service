import { CosmosClient, type Container, type Resource } from '@azure/cosmos';
import type { LoanReservation } from '../domain/loan.model';
import {
  type ILoanRepository,
  type LoanReader,
  type LoanRow,
  LoanConflictError,
  LoanNotFoundError,
  type StoredLoan,
} from '../domain/loan-repo';

type Document = Omit<LoanReservation, 'etag'> & Partial<Resource> & { _attachments?: string };

function fromDocument(doc?: Document): StoredLoan {
  if (!doc?._etag) throw new Error('Missing reservation or version in Cosmos DB response');
  const { _etag, _ts, _rid, _self, _attachments, ...loan } = doc;
  return { ...loan, etag: _etag };
}

function status(error: unknown): number | undefined {
  if (error && typeof error === 'object' && 'code' in error) return Number(error.code);
}

const listFields =
  'SELECT c.id, c.studentId, c.modelId, c.deviceId, c.status, ' +
  'c.reservedAt, c.dueDate, c.collectedAt, c.returnedAt, c.releasePending FROM c';

/** Store reservations in LoanDB using /studentId as the partition key. */
export class CosmosLoanRepository implements ILoanRepository, LoanReader {
  constructor(private readonly container: Container) {}

  /** Limit reads to the authenticated student's partition. */
  async listForStudent(studentId: string): Promise<LoanRow[]> {
    const { resources } = await this.container.items
      .query<LoanRow>(
        {
          query: listFields + ' WHERE c.studentId = @studentId ORDER BY c.reservedAt DESC',
          parameters: [{ name: '@studentId', value: studentId }],
        },
        { partitionKey: studentId }
      )
      .fetchAll();
    return resources;
  }

  /** Include active loans regardless of age and recently closed loans across partitions. */
  async listForStaff(recentSince: string): Promise<LoanRow[]> {
    const { resources } = await this.container.items
      .query<LoanRow>({
        query:
          listFields +
          " WHERE c.releasePending = true OR c.status IN ('RESERVED', 'COLLECTED', 'OVERDUE')" +
          " OR (c.status IN ('RETURNED', 'CANCELLED') AND c.updatedAt >= @since)" +
          ' ORDER BY c.reservedAt DESC',
        parameters: [{ name: '@since', value: recentSince }],
      })
      .fetchAll();
    return resources;
  }

  /** Resolve the partition from a staff-visible ID. Reject ambiguous IDs across partitions. */
  async findForHandover(id: string): Promise<StoredLoan | null> {
    const { resources } = await this.container.items
      .query<Document>({
        query: 'SELECT TOP 2 * FROM c WHERE c.id = @id',
        parameters: [{ name: '@id', value: id }],
      })
      .fetchAll();
    if (resources.length > 1) throw new LoanConflictError('Ambiguous loan ID');
    return resources.length ? fromDocument(resources[0]) : null;
  }

  /** Read by partition and document ID without a cross-partition query. */
  async findById(studentId: string, id: string): Promise<StoredLoan | null> {
    try {
      const result = await this.container.item(id, studentId).read<Document>();
      if (result.statusCode === 404) return null;
      return fromDocument(result.resource);
    } catch (error) {
      if (status(error) === 404) return null;
      throw error;
    }
  }

  /** Reject duplicate IDs within the student's partition. */
  async create(loan: LoanReservation): Promise<StoredLoan> {
    const document = { ...loan };
    delete document.etag;
    try {
      const result = await this.container.items.create(document);
      return fromDocument(result.resource);
    } catch (error) {
      if (status(error) === 409) throw new LoanConflictError('Reservation already exists');
      throw error;
    }
  }

  /** Use If-Match so concurrent updates cannot overwrite each other. */
  async update({ etag, ...loan }: StoredLoan): Promise<StoredLoan> {
    if (!etag?.trim() || etag.trim() === '*') throw new Error('A specific version is required');
    try {
      const result = await this.container.item(loan.id, loan.studentId).replace(loan, {
        accessCondition: { type: 'IfMatch', condition: etag },
      });
      return fromDocument(result.resource);
    } catch (error) {
      if (status(error) === 412) throw new LoanConflictError('Reservation has changed');
      if (status(error) === 404) throw new LoanNotFoundError('Reservation not found');
      throw error;
    }
  }
}

/** Open the Terraform-managed loan container without creating cloud resources. */
export function openLoanContainer(env = process.env): Container {
  const {
    COSMOS_ENDPOINT: endpoint,
    COSMOS_KEY: key,
    COSMOS_DATABASE_NAME,
    COSMOS_DATABASE_ID,
  } = env;
  if (!endpoint || !key || (COSMOS_DATABASE_NAME || COSMOS_DATABASE_ID) !== 'LoanDB') {
    throw new Error('Invalid LoanDB configuration');
  }
  return new CosmosClient({ endpoint, key }).database('LoanDB').container('LoanReservations');
}
