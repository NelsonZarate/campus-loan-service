import type { Container } from '@azure/cosmos';
import { describe, expect, it, vi } from 'vitest';
import { LoanConflictError, LoanNotFoundError } from '../domain/loan-repo';
import type { LoanReservation } from '../domain/loan.model';
import { CosmosLoanRepository, openLoanContainer } from './cosmos-loan-repo';

const now = '2026-12-14T10:00:00Z';
const loan: LoanReservation = {
  id: 'loan-1',
  studentId: 'student-1',
  studentEmail: 'student@example.org',
  studentName: 'Test Student',
  modelId: 'model-1',
  deviceId: 'unit-1',
  assetTag: 'A1',
  status: 'RESERVED',
  reservedAt: now,
  dueDate: '2026-12-16T10:00:00Z',
  createdAt: now,
  updatedAt: now,
  collectedAt: null,
  returnedAt: null,
};

function setup() {
  const read = vi.fn();
  const replace = vi.fn();
  const create = vi.fn();
  const item = vi.fn(() => ({ read, replace }));
  const repo = new CosmosLoanRepository({ item, items: { create } } as unknown as Container);
  return { repo, item, read, replace, create };
}

describe('CosmosLoanRepository', () => {
  it('uses the student partition and maps the Cosmos version', async () => {
    const { repo, item, read } = setup();
    read.mockResolvedValue({ resource: { ...loan, _etag: 'v1', _ts: 10, _rid: 'internal' } });
    expect(await repo.findById(loan.studentId, loan.id)).toEqual({ ...loan, etag: 'v1' });
    expect(item).toHaveBeenCalledWith(loan.id, loan.studentId);
  });

  it('returns null for both SDK forms of a missing document', async () => {
    const { repo, read } = setup();
    read.mockResolvedValueOnce({ statusCode: 404 }).mockRejectedValueOnce({ code: 404 });
    expect(await repo.findById('other', loan.id)).toBeNull();
    expect(await repo.findById('other', loan.id)).toBeNull();
  });

  it('inserts without sending an old version', async () => {
    const { repo, create } = setup();
    create.mockResolvedValue({ resource: { ...loan, _etag: 'v1' } });
    expect(await repo.create({ ...loan, etag: 'old' })).toEqual({ ...loan, etag: 'v1' });
    expect(create).toHaveBeenCalledWith(loan);
  });

  it('reports a duplicate without overwriting it', async () => {
    const { repo, create } = setup();
    create.mockRejectedValue({ code: 409 });
    await expect(repo.create(loan)).rejects.toThrow(LoanConflictError);
  });

  it('sends If-Match, returns the new version and reports a stale write', async () => {
    const { repo, item, replace } = setup();
    replace
      .mockResolvedValueOnce({ resource: { ...loan, _etag: 'v2' } })
      .mockRejectedValueOnce({ code: 412 });
    const first = { ...loan, etag: 'v1' };
    expect(await repo.update(first)).toEqual({ ...loan, etag: 'v2' });
    expect(item).toHaveBeenCalledWith(loan.id, loan.studentId);
    expect(replace).toHaveBeenCalledWith(loan, {
      accessCondition: { type: 'IfMatch', condition: 'v1' },
    });
    await expect(repo.update(first)).rejects.toThrow(LoanConflictError);
  });

  it.each(['', ' ', '*'])('rejects unsafe version "%s" before writing', async etag => {
    const { repo, replace } = setup();
    await expect(repo.update({ ...loan, etag })).rejects.toThrow('specific version');
    expect(replace).not.toHaveBeenCalled();
  });

  it('distinguishes deletion from transient failure', async () => {
    const { repo, replace } = setup();
    replace.mockRejectedValueOnce({ code: 404 }).mockRejectedValueOnce({ code: 503 });
    const stored = { ...loan, etag: 'v1' };
    await expect(repo.update(stored)).rejects.toThrow(LoanNotFoundError);
    await expect(repo.update(stored)).rejects.toEqual({ code: 503 });
  });

  it('rejects an incomplete storage response', async () => {
    const { repo, read } = setup();
    read.mockResolvedValue({ resource: loan });
    await expect(repo.findById(loan.studentId, loan.id)).rejects.toThrow('Missing reservation');
  });

  it('refuses another database', () => {
    expect(() =>
      openLoanContainer({
        COSMOS_ENDPOINT: 'https://example.org',
        COSMOS_KEY: 'test',
        COSMOS_DATABASE_NAME: 'DeviceInventory',
      })
    ).toThrow('Invalid LoanDB configuration');
  });
});

describe('Loan listing queries', () => {
  function reader() {
    const query = vi.fn(() => ({ fetchAll: async () => ({ resources: [loan] }) }));
    const repo = new CosmosLoanRepository({ items: { query } } as unknown as Container);
    return { query, repo };
  }

  it('uses a parameter and the partition key to isolate the student', async () => {
    const { query, repo } = reader();
    expect(await repo.listForStudent(loan.studentId)).toEqual([loan]);
    expect(query).toHaveBeenCalledWith(
      {
        query: expect.stringContaining('WHERE c.studentId = @studentId ORDER BY c.reservedAt DESC'),
        parameters: [{ name: '@studentId', value: loan.studentId }],
      },
      { partitionKey: loan.studentId }
    );
  });

  it('keeps older active loans and limits closed loans by their last update', async () => {
    const { query, repo } = reader();
    await repo.listForStaff(now);
    expect(query).toHaveBeenCalledWith({
      query: expect.stringContaining(
        "c.status IN ('RESERVED', 'COLLECTED', 'OVERDUE') OR (c.status IN ('RETURNED', 'CANCELLED') AND c.updatedAt >= @since) ORDER BY c.reservedAt DESC"
      ),
      parameters: [{ name: '@since', value: now }],
    });
  });
});

it('resolves a staff lookup by ID with its partition and ETag, rejecting ambiguity', async () => {
  const doc = { ...loan, _etag: 'v1' };
  const fetchAll = vi
    .fn()
    .mockResolvedValueOnce({ resources: [] })
    .mockResolvedValueOnce({ resources: [doc] })
    .mockResolvedValueOnce({ resources: [doc, { ...doc, studentId: 'other' }] });
  const query = vi.fn(() => ({ fetchAll }));
  const repo = new CosmosLoanRepository({ items: { query } } as unknown as Container);
  expect(await repo.findForHandover(loan.id)).toBeNull();
  expect(query).toHaveBeenCalledWith({
    query: 'SELECT TOP 2 * FROM c WHERE c.id = @id',
    parameters: [{ name: '@id', value: loan.id }],
  });
  expect(await repo.findForHandover(loan.id)).toEqual({ ...loan, etag: 'v1' });
  await expect(repo.findForHandover(loan.id)).rejects.toThrow(LoanConflictError);
});
