import {
  NotificationError,
  type INotificationClient,
  type LoanNotification,
} from '../domain/notification-client';

/** Send one bounded request. Resolve configuration at send time so a missing URL cannot block handovers. */
export class HttpNotificationClient implements INotificationClient {
  constructor(
    private readonly env = process.env,
    private readonly request = fetch
  ) {}
  async send({ kind, ...payload }: LoanNotification, correlationId: string) {
    const url = URL.parse(this.env.NOTIFICATION_SERVICE_URL ?? '');
    const key = this.env.INTERNAL_SERVICE_KEY;
    if (
      !url ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !/^\/(api\/?)?$/.test(url.pathname) ||
      !(
        url.protocol === 'https:' ||
        (url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname))
      ) ||
      !key?.trim() ||
      key.trim() === 'change-in-ci-or-tfvars'
    )
      throw new NotificationError(false);
    try {
      const response = await this.request(url.origin + '/api/internal/events/' + kind, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(2000),
        headers: {
          'Content-Type': 'application/json',
          'x-service-key': key,
          'x-correlation-id': correlationId,
        },
        body: JSON.stringify(payload),
      });
      const status = response.status;
      if (status !== 200)
        throw new NotificationError(status === 408 || status === 429 || status >= 500, status);
      const result = await response.json();
      if (result?.failed !== 0 || (payload.studentEmail && result.borrowerAccepted !== true))
        throw new NotificationError(true);
    } catch (error) {
      if (error instanceof NotificationError) throw error;
      throw new NotificationError(true);
    }
  }
}
