import { HttpRequest, HttpResponse, InvocationContext } from '@azure/functions';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getLoanRepository } from '../config/appServices';
import { listLoansHttp } from './list-loans-http';

const repo = vi.hoisted(() => ({ listForStudent: vi.fn(), listForStaff: vi.fn() }));
vi.mock('../config/appServices', () => ({ getLoanRepository: vi.fn(() => repo) }));
// Exercise requireRole itself. The verifier has separate signed-token tests.
vi.mock('../middleware/verify-access-token', () => ({
  createVerifier: () => async (header: string | null) => {
    if (!header || header === 'invalid') return null;
    const roles = header === 'none' ? [] : header === 'staff' ? ['staff'] : ['student'];
    return { subject: header, roles };
  },
}));

const summary = {
  id: 'loan-a',
  modelId: 'ipad-air',
  deviceId: 'ipad-air-01',
  status: 'RESERVED',
  reservedAt: '2026-12-27T10:00:00.000Z',
  dueDate: '2026-12-29T10:00:00.000Z',
  collectedAt: null,
  returnedAt: null,
};
const records = [
  { ...summary, studentId: 'a', studentEmail: 'private', notes: 'internal', _etag: 'v1' },
  { ...summary, id: 'loan-b', studentId: 'b', deviceId: 'ipad-air-02' },
];
async function get(identity?: string, correlationId = 'req-1') {
  const request = new HttpRequest({
    method: 'GET',
    url: 'http://localhost:7072/api/loans?studentId=b&role=staff',
    headers: {
      ...(identity ? { authorization: identity } : {}),
      'x-correlation-id': correlationId,
      'x-role': 'staff',
    },
  });
  const result = await listLoansHttp(request, new InvocationContext({ logHandler: () => {} }));
  return new HttpResponse(result);
}

beforeEach(() => {
  vi.clearAllMocks();
});
afterEach(() => {
  vi.useRealTimers();
});

it.each([undefined, 'invalid'])(
  'rejects missing or invalid credentials (%s) before storage',
  async token => {
    const response = await get(token);
    expect(response.status).toBe(401);
    expect(response.headers.get('www-authenticate')).toBe('Bearer');
    expect(getLoanRepository).not.toHaveBeenCalled();
  }
);
it('rejects an account with no supported role', async () => {
  expect((await get('none')).status).toBe(403);
  expect(getLoanRepository).not.toHaveBeenCalled();
});
it('uses the verified student despite query parameters and drops unrelated rows and internal fields', async () => {
  repo.listForStudent.mockResolvedValueOnce(records);
  const response = await get('a');
  expect(repo.listForStudent).toHaveBeenCalledWith('a');
  expect(repo.listForStaff).not.toHaveBeenCalled();
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual([summary]);
  expect(response.headers.get('cache-control')).toBe('no-store');
  expect(response.headers.get('x-correlation-id')).toBe('req-1');
});
it('returns an empty array for a new student and replaces an invalid correlation ID', async () => {
  repo.listForStudent.mockResolvedValueOnce([]);
  const response = await get('new', 'invalid id');
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual([]);
  expect(response.headers.get('x-correlation-id')).toMatch(/^[a-f0-9-]{36}$/);
});
it('requests active and recently updated loans for staff without exposing personal data', async () => {
  vi.useFakeTimers().setSystemTime(new Date('2026-12-27T10:00:00.000Z'));
  repo.listForStaff.mockResolvedValueOnce(records);
  const response = await get('staff');
  expect(repo.listForStudent).not.toHaveBeenCalled();
  expect(repo.listForStaff).toHaveBeenCalledWith('2026-12-20T10:00:00.000Z');
  expect(await response.json()).toEqual([
    summary,
    { ...summary, id: 'loan-b', deviceId: 'ipad-air-02' },
  ]);
});
it('returns a sanitised error when Cosmos DB is unavailable', async () => {
  repo.listForStudent.mockRejectedValueOnce(new Error('private database details'));
  const response = await get('a');
  expect(response.status).toBe(503);
  expect(await response.json()).toEqual({ error: 'Loan history unavailable' });
});

it('only exposes pending inventory work to staff', async () => {
  const pending = { ...records[0], releasePending: true, status: 'RETURNED' };
  repo.listForStaff.mockResolvedValueOnce([pending]);
  repo.listForStudent.mockResolvedValueOnce([pending]);
  expect(await (await get('staff')).json()).toEqual([
    { ...summary, status: 'RETURNED', releasePending: true },
  ]);
  expect(await (await get('a')).json()).toEqual([{ ...summary, status: 'RETURNED' }]);
});
