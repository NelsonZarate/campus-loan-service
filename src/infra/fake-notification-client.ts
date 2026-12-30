import type {
  INotificationClient,
  LoanNotification,
  NotificationError,
} from '../domain/notification-client';

/** Capture attempts and simulate a sequence of failures without touching the network. */
export class FakeNotificationClient implements INotificationClient {
  readonly attempts: { event: LoanNotification; correlationId: string }[] = [];
  constructor(private readonly failures: NotificationError[] = []) {}
  async send(event: LoanNotification, correlationId: string) {
    this.attempts.push({ event: { ...event }, correlationId });
    const failure = this.failures.shift();
    if (failure) throw failure;
  }
}
