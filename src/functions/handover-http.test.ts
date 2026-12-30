import { FakeNotificationClient } from '../infra/fake-notification-client';
import { HttpRequest, HttpResponse, InvocationContext } from '@azure/functions';
import { beforeEach, expect, it, vi } from 'vitest';
import { LoanConflictError, type StoredLoan } from '../domain/loan-repo';
import { FakeCatalogueClient } from '../infra/fake-catalogue-client';
import { collectLoanHttp, returnLoanHttp } from './handover-http';

vi.mock('../config/appServices', () => ({
  getHandoverServices: () => ({ loans, catalogue, notifications, warn }),
}));
vi.mock('../middleware/verify-access-token', () => ({
  createVerifier: () => async (header: string | null) =>
    header && header !== 'invalid' ? { subject: header, roles: [header] } : null,
}));

const unit = { modelId: 'eos-r6', deviceId: 'camera-1', assetTag: 'A1' };
const start = '2026-12-27T10:00:00Z';
let notifications: FakeNotificationClient;
const warn = vi.fn();
let record: StoredLoan;
let catalogue: FakeCatalogueClient;
const loans = {
  findForHandover: vi.fn(async (id: string) => (id === record.id ? { ...record } : null)),
  update: vi.fn(async (loan: StoredLoan) => {
    if (loan.etag !== record.etag) throw new LoanConflictError();
    record = { ...loan, etag: loan.etag + 'x' };
    return record;
  }),
};
beforeEach(async () => {
  vi.clearAllMocks();
  notifications = new FakeNotificationClient();
  record = {
    ...unit,
    id: 'loan-a',
    studentId: 'student-a',
    studentEmail: 'borrower@example.org',
    status: 'RESERVED',
    etag: 'v1',
    reservedAt: start,
    dueDate: '2026-12-29T10:00:00Z',
    collectedAt: null,
    returnedAt: null,
    createdAt: start,
    updatedAt: start,
  };
  catalogue = new FakeCatalogueClient([unit]);
  await catalogue.allocate({ modelId: unit.modelId, loanId: record.id, correlationId: 'reserve' });
  vi.spyOn(catalogue, 'release');
});

async function patch(action: 'collect' | 'return', role = 'staff', id = 'loan-a') {
  const request = new HttpRequest({
    method: 'PATCH',
    url: 'http://localhost:7072/api/loans/' + id + '/' + action,
    params: { id },
    headers: {
      ...(role ? { authorization: role } : {}),
      'x-role': 'staff',
      'x-correlation-id': 'demo',
    },
  });
  const handler = action === 'collect' ? collectLoanHttp : returnLoanHttp;
  return new HttpResponse(await handler(request, new InvocationContext({ logHandler: () => {} })));
}

for (const action of ['collect', 'return'] as const) {
  it.each([
    ['', 401],
    ['invalid', 401],
    ['student', 403],
    ['none', 403],
  ] as const)(action + ' rejects %s before storage', async (role, status) => {
    expect((await patch(action, role)).status).toBe(status);
    expect(loans.findForHandover).not.toHaveBeenCalled();
    expect(catalogue.release).not.toHaveBeenCalled();
  });
  it(action + ' rejects invalid and missing loans', async () => {
    expect((await patch(action, 'staff', 'bad id')).status).toBe(400);
    expect((await patch(action, 'staff', 'missing')).status).toBe(404);
  });
}

it('records each handover once, preserves the due date and restores stock only on return', async () => {
  const collected = await patch('collect');
  expect(collected.status).toBe(200);
  expect(collected.headers.get('x-correlation-id')).toBe('demo');
  expect(collected.headers.get('cache-control')).toBe('no-store');
  const body = await collected.json();
  expect(body).toEqual({
    id: record.id,
    deviceId: unit.deviceId,
    modelId: unit.modelId,
    status: 'COLLECTED',
    reservedAt: start,
    dueDate: '2026-12-29T10:00:00Z',
    collectedAt: expect.any(String),
    returnedAt: null,
  });
  expect(await (await patch('collect')).json()).toEqual(body);
  expect(catalogue.inventory(unit.modelId)[0].loanId).toBe(record.id);
  const returned = await patch('return');
  expect(returned.status).toBe(200);
  const result = await returned.json();
  expect(result).toMatchObject({
    status: 'RETURNED',
    collectedAt: record.collectedAt,
    returnedAt: expect.any(String),
  });
  expect(await (await patch('return')).json()).toEqual(result);
  expect(catalogue.inventory(unit.modelId)[0].loanId).toBeNull();
  expect(catalogue.release).toHaveBeenCalledExactlyOnceWith({
    modelId: unit.modelId,
    deviceId: unit.deviceId,
    loanId: record.id,
    correlationId: 'demo',
  });
  expect(loans.update).toHaveBeenCalledTimes(3);
  expect((await patch('collect')).status).toBe(409);
});

it('blocks premature returns and cancelled loans', async () => {
  expect((await patch('return')).status).toBe(409);
  record.status = 'CANCELLED';
  expect((await patch('collect')).status).toBe(409);
  expect((await patch('return')).status).toBe(409);
  expect(loans.update).not.toHaveBeenCalled();
  expect(catalogue.release).not.toHaveBeenCalled();
});

it('accepts a late return after collection', async () => {
  await patch('collect');
  record.status = 'OVERDUE';
  expect((await patch('return')).status).toBe(200);
});

it('does not release stock if the durable return fails', async () => {
  await patch('collect');
  loans.update.mockRejectedValueOnce(new Error('private storage error'));
  const response = await patch('return');
  expect(response.status).toBe(503);
  expect(await response.text()).not.toContain('private');
  expect(record.status).toBe('COLLECTED');
  expect(catalogue.release).not.toHaveBeenCalled();
});

it('retries an interrupted stock update without changing the return time', async () => {
  await patch('collect');
  vi.mocked(catalogue.release).mockRejectedValueOnce(new Error('offline'));
  expect((await patch('return')).status).toBe(503);
  expect(record.releasePending).toBe(true);
  expect(notifications.attempts).toHaveLength(1);
  const timestamp = record.returnedAt;
  expect((await patch('return')).status).toBe(200);
  expect(record.returnedAt).toBe(timestamp);
  expect(notifications.attempts[1].event).toMatchObject({
    kind: 'returned',
    returnedAt: timestamp,
    releasePending: false,
  });
  expect(record.releasePending).toBe(false);
});

it('uses the ETag to stop competing returns before a second release', async () => {
  await patch('collect');
  const responses = await Promise.all([patch('return'), patch('return')]);
  expect(responses.map(r => r.status).sort()).toEqual([200, 409]);
  expect(catalogue.release).toHaveBeenCalledTimes(1);
});

it('keeps an uncertain release visible without freeing a new reservation', async () => {
  await patch('collect');
  const release = catalogue.release.bind(catalogue);
  vi.mocked(catalogue.release).mockImplementationOnce(async request => {
    await release(request);
    throw new Error('Acknowledgement lost');
  });
  expect((await patch('return')).status).toBe(503);
  await catalogue.allocate({ modelId: unit.modelId, loanId: 'new-loan', correlationId: 'new' });
  expect((await patch('return')).status).toBe(503);
  expect(record.releasePending).toBe(true);
  expect(catalogue.inventory(unit.modelId)[0].loanId).toBe('new-loan');
});

it('emits once per committed transition and keeps the borrower private', async () => {
  for (const action of ['collect', 'collect', 'return', 'return'] as const) {
    const res = await patch(action);
    expect(res.status).toBe(200);
    expect(await res.text()).not.toContain('@');
  }
  const common = {
    loanId: record.id,
    assetTag: record.assetTag,
    studentEmail: record.studentEmail,
  };
  expect(notifications.attempts).toEqual([
    {
      correlationId: 'demo',
      event: {
        ...common,
        kind: 'collected',
        collectedAt: record.collectedAt,
        dueDate: record.dueDate,
      },
    },
    {
      correlationId: 'demo',
      event: {
        ...common,
        kind: 'returned',
        modelId: record.modelId,
        returnedAt: record.returnedAt,
        releasePending: false,
      },
    },
  ]);
});
it('keeps the successful response and restored inventory if notification crashes', async () => {
  vi.spyOn(notifications, 'send').mockRejectedValue(Error('private@example.org'));
  expect((await patch('collect')).status).toBe(200);
  expect((await patch('return')).status).toBe(200);
  expect(record.releasePending).toBe(false);
  expect(catalogue.inventory(unit.modelId)[0].loanId).toBeNull();
  expect(warn).toHaveBeenCalledTimes(2);
  expect(JSON.stringify(warn.mock.calls)).not.toContain('@');
});
it('avoids notifications on a failed handover write', async () => {
  loans.update.mockRejectedValueOnce(Error());
  expect((await patch('collect')).status).toBe(503);
  expect(notifications.attempts).toHaveLength(0);
});

it('preserves the handover when an older reservation has no verified contact', async () => {
  delete record.studentEmail;
  expect((await patch('collect')).status).toBe(200);
  expect((await patch('return')).status).toBe(200);
  expect(record.releasePending).toBe(false);
  expect(notifications.attempts).toHaveLength(0);
  expect(warn).toHaveBeenCalledWith(
    expect.objectContaining({ event: 'borrower_email_missing', correlationId: 'demo' })
  );
});
