import { expect, it, vi } from 'vitest';
import { HttpNotificationClient } from './http-notification-client';
import { FakeNotificationClient } from './fake-notification-client';
import { NotificationError, type LoanNotification } from '../domain/notification-client';
import { ResilientNotificationClient } from '../app/resilient-notification-client';

const env = {
  NOTIFICATION_SERVICE_URL: 'https://notification.example.org',
  INTERNAL_SERVICE_KEY: 'test-private',
};
const event: LoanNotification = {
  kind: 'collected',
  assetTag: 'A1',
  studentEmail: 'test@example.org',
  loanId: 'loan',
  dueDate: '2027-01-02T10:00:00Z',
  collectedAt: '2026-12-31T11:00:00Z',
};
it.each(['https://notification.example.org', 'http://localhost:7073/api/'])(
  'posts only the minimal event to %s',
  async url => {
    const request = vi.fn().mockResolvedValue(Response.json({ borrowerAccepted: true, failed: 0 }));
    await new HttpNotificationClient({ ...env, NOTIFICATION_SERVICE_URL: url }, request).send(
      event,
      'trace'
    );
    const [endpoint, options] = request.mock.calls[0];
    expect(endpoint).toBe(new URL(url).origin + '/api/internal/events/collected');
    expect(options).toMatchObject({
      method: 'POST',
      redirect: 'error',
      headers: { 'x-service-key': 'test-private', 'x-correlation-id': 'trace' },
    });
    expect(options.headers.authorization).toBeUndefined();
    expect(JSON.parse(options.body)).toEqual({ ...event, kind: undefined });
    expect(options.signal).toBeInstanceOf(AbortSignal);
  }
);
it.each(['http://example.org', 'https://user@example.org', 'https://example.org/api?x=1', ''])(
  'blocks insecure or invalid targets %s',
  async url => {
    const request = vi.fn();
    await expect(
      new HttpNotificationClient({ ...env, NOTIFICATION_SERVICE_URL: url }, request).send(
        event,
        'trace'
      )
    ).rejects.toMatchObject({ retryable: false });
    expect(request).not.toHaveBeenCalled();
  }
);
it.each([400, 401, 403, 404, 408, 429, 500, 503])(
  'classifies HTTP %i with bounded attempts',
  async status => {
    const request = vi.fn().mockImplementation(async () => new Response(null, { status }));
    const warn = vi.fn(),
      sleep = vi.fn(async () => {});
    await new ResilientNotificationClient(
      new HttpNotificationClient(env, request),
      warn,
      sleep
    ).send(event, 'trace');
    const transient = status === 408 || status === 429 || status >= 500;
    expect(request).toHaveBeenCalledTimes(transient ? 3 : 1);
    expect(sleep.mock.calls).toEqual(transient ? [[200], [400]] : []);
    expect(warn).toHaveBeenLastCalledWith(
      expect.objectContaining({ event: 'notification_failed', status, correlationId: 'trace' })
    );
    expect(JSON.stringify(warn.mock.calls)).not.toMatch(/test-private|test@example/);
  }
);
it('reuses the event and correlation ID on recovery', async () => {
  const client = new FakeNotificationClient([new NotificationError(true)]);
  const warn = vi.fn();
  await new ResilientNotificationClient(client, warn, async () => {}).send(event, 'trace');
  expect(client.attempts).toEqual(Array(2).fill({ event, correlationId: 'trace' }));
  expect(warn).toHaveBeenCalledTimes(1);
});
it('recovers from a timeout and a partial response', async () => {
  const request = vi
    .fn()
    .mockRejectedValueOnce(Error('timeout'))
    .mockResolvedValueOnce(Response.json({ failed: 1 }))
    .mockResolvedValueOnce(Response.json({ failed: 0, borrowerAccepted: true }));
  const warn = vi.fn();
  await new ResilientNotificationClient(
    new HttpNotificationClient(env, request),
    warn,
    async () => {}
  ).send(event, 'trace');
  expect(request).toHaveBeenCalledTimes(3);
  expect(warn).toHaveBeenCalledTimes(2);
});
