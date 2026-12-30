/** Only the fields needed by Notification. Never forward a student's bearer token. */
export type LoanNotification = {
  loanId: string;
  assetTag: string;
} & (
  | { kind: 'collected'; studentEmail: string; collectedAt: string; dueDate: string }
  | {
      kind: 'returned';
      studentEmail?: string;
      modelId: string;
      returnedAt: string;
      releasePending: false;
    }
);

/** A single delivery attempt, or a resilient wrapper around a transport. */
export interface INotificationClient {
  send(event: LoanNotification, correlationId: string): Promise<void>;
}

/** A sanitised transport failure that carries no contact details or credentials. */
export class NotificationError extends Error {
  constructor(
    readonly retryable: boolean,
    readonly status?: number
  ) {
    super('Notification request failed');
  }
}
