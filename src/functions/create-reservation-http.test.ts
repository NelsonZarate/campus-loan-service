import { HttpRequest, HttpResponse, InvocationContext } from '@azure/functions';
import { beforeEach, expect, it, vi } from 'vitest';
import { getLoanServices } from '../config/appServices';
import { LoanConflictError, type StoredLoan, type ILoanRepository } from '../domain/loan-repo';
import { FakeCatalogueClient } from '../infra/fake-catalogue-client';
import { createReservationHttp } from './create-reservation-http';

vi.mock('../config/appServices', () => ({ getLoanServices: vi.fn() }));
// Exercise the real role guard with controlled identities. JWT signatures are tested separately.
vi.mock('../middleware/verify-access-token', () => ({
  createVerifier: () => async (header: string | null) =>
    header ? { subject: header, roles: [header === 'staff' ? 'staff' : 'student'] } : null,
}));

const context = new InvocationContext({ logHandler: () => {} });
const modelId = 'eos-r6';
const unit = { modelId, deviceId: 'camera-1', assetTag: 'A1' };
let catalogue: FakeCatalogueClient;
let loans: ILoanRepository;
let records: Map<string, StoredLoan>;

beforeEach(() => {
  vi.clearAllMocks();
  catalogue = new FakeCatalogueClient([unit]);
  records = new Map();
  loans = {
    findById: async (student, id) =>
      records.get(id)?.studentId === student ? records.get(id)! : null,
    create: async (loan) => {
      if (records.has(loan.id)) throw new LoanConflictError();
      const saved = { ...loan, etag: 'v1' };
      records.set(loan.id, saved);
      return saved;
    },
    update: vi.fn(),
  };
  vi.mocked(getLoanServices).mockReturnValue({ loans, catalogue });
});

async function post(student = 'alice', body: unknown = { modelId }, key?: string) {
  const req = new HttpRequest({
    url: 'http://localhost:7072/api/loans',
    method: 'POST',
    headers: {
      'x-correlation-id': 'demo',
      ...(student ? { authorization: student } : {}),
      ...(key ? { 'Idempotency-Key': key } : {}),
    },
    body: { string: typeof body === 'string' ? body : JSON.stringify(body) },
  });
  const response = new HttpResponse(await createReservationHttp(req, context));
  expect(response.headers.get('x-correlation-id')).toBe('demo');
  return { status: response.status, body: (await response.json()) as StoredLoan };
}

it('reserves the last unit once for 48 hours', async () => {
  const results = await Promise.all([post('alice'), post('bob')]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(records.size).toBe(1);
  const [loan] = records.values();
  expect(loan).toMatchObject({
    ...unit,
    studentId: results[0].status === 201 ? 'alice' : 'bob',
    status: 'RESERVED',
    etag: 'v1',
  });
  expect(Date.parse(loan.dueDate) - Date.parse(loan.reservedAt)).toBe(172800000);
  const success = results.find((r) => r.status === 201)!;
  expect(success.body).toMatchObject({ id: loan.id, dueDate: loan.dueDate });
  expect(success.body).not.toHaveProperty('studentId');
});
it('rejects unauthenticated callers and staff before accessing storage', async () => {
  expect((await post('')).status).toBe(401);
  expect((await post('staff')).status).toBe(403);
  expect(getLoanServices).not.toHaveBeenCalled();
});
it('rejects malformed or spoofed requests', async () => {
  for (const body of ['{', {}, null, { modelId, studentId: 'bob' }, { modelId: '../bad' }])
    expect((await post('alice', body)).status).toBe(400);
  expect(getLoanServices).not.toHaveBeenCalled();
});
it('reports unknown models', async () => {
  expect((await post('alice', { modelId: 'missing' })).status).toBe(404);
});
it('replays a request without another allocation and scopes keys to students', async () => {
  const allocate = vi.spyOn(catalogue, 'allocate');
  const book = () => post('alice', { modelId }, 'key');
  const first = await book();
  expect(first.status).toBe(201);
  expect(await book()).toEqual({ ...first, status: 200 });
  expect((await post('alice', { modelId: 'other' }, 'key')).status).toBe(409);
  expect(allocate).toHaveBeenCalledTimes(1);
  expect((await post('bob', { modelId }, 'key')).status).toBe(409);
});
it('keeps the winning reservation when two identical inserts race', async () => {
  const release = vi.spyOn(catalogue, 'release');
  const book = () => post('alice', { modelId }, 'key');
  const results = await Promise.all([book(), book()]);
  expect(results.map((r) => r.status).sort()).toEqual([200, 201]);
  expect(results[0].body.id).toBe(results[1].body.id);
  expect(release).not.toHaveBeenCalled();
});
it('returns the unit when persistence fails', async () => {
  vi.spyOn(loans, 'create').mockRejectedValueOnce(new Error('write failed'));
  const release = vi.spyOn(catalogue, 'release');
  expect((await post()).status).toBe(503);
  expect(release).toHaveBeenCalledWith({
    deviceId: unit.deviceId,
    modelId,
    correlationId: 'demo',
    loanId: expect.any(String),
  });
  expect((await post('bob')).status).toBe(201);
});
it('does not release an already committed write after a lost response', async () => {
  const save = loans.create;
  loans.create = async (loan) => {
    await save(loan);
    throw new Error('timeout');
  };
  expect((await post()).status).toBe(200);
  expect((await post('bob')).status).toBe(409);
});
it('flags failed compensation without exposing internals', async () => {
  vi.spyOn(loans, 'create').mockRejectedValueOnce(new Error('write failed'));
  vi.spyOn(catalogue, 'release').mockRejectedValueOnce(new Error('release failed'));
  const log = vi.spyOn(context, 'error');
  expect(await post()).toEqual({ status: 503, body: { error: 'Reservation service unavailable' } });
  expect(log).toHaveBeenCalledWith(
    expect.objectContaining({ event: 'reservation_recovery_required', correlationId: 'demo' })
  );
});
it('does not release when the write outcome cannot be checked', async () => {
  vi.spyOn(loans, 'create').mockRejectedValueOnce(new Error());
  vi.spyOn(loans, 'findById').mockRejectedValueOnce(new Error());
  const release = vi.spyOn(catalogue, 'release');
  expect((await post()).status).toBe(503);
  expect(release).not.toHaveBeenCalled();
});
