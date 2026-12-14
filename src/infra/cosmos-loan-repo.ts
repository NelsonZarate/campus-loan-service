import { CosmosClient, type Container, type Resource } from '@azure/cosmos';
import type { LoanReservation } from '../domain/loan.model';
import {
  type ILoanRepository,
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

/** Store reservations in LoanDB using /studentId as the partition key. */
export class CosmosLoanRepository implements ILoanRepository {
  constructor(private readonly container: Container) {}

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
