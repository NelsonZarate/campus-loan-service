import {
  NotificationError,
  type INotificationClient,
  type LoanNotification,
} from '../domain/notification-client';

export type Warn = (details: Record<string, unknown>) => void;

/** Retry transient failures only. A committed loan is independent of email delivery. */
export class ResilientNotificationClient implements INotificationClient {
  constructor(
    private readonly transport: INotificationClient,
    private readonly warn: Warn,
    private readonly sleep = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms))
  ) {}
  async send(event: LoanNotification, correlationId: string) {
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        await this.transport.send(event, correlationId);
        return;
      } catch (error) {
        const failure = error instanceof NotificationError ? error : undefined;
        const retry = !!failure?.retryable && attempt < 3;
        this.warn({
          event: retry ? 'notification_retry' : 'notification_failed',
          kind: event.kind,
          correlationId,
          loanId: event.loanId,
          attempt,
          status: failure?.status,
        });
        if (!retry) return;
        await this.sleep(200 * 2 ** (attempt - 1));
      }
    }
  }
}
