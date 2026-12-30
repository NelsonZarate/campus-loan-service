import type { INotificationClient, LoanNotification } from '../domain/notification-client';
import type { Warn } from './resilient-notification-client';
import type { ICatalogueClient } from '../domain/catalogue-client';
import { LoanConflictError, LoanNotFoundError, type HandoverRepository } from '../domain/loan-repo';

export type Action = 'collect' | 'return';

/** The handover is durable but the inventory update still needs confirmation. */
export class ReleasePendingError extends Error {}

/** Record a staff handover with optimistic concurrency and stable timestamps on retry. */
export async function handover(
  {
    loans,
    catalogue,
    notifications,
    warn,
  }: {
    loans: HandoverRepository;
    catalogue: ICatalogueClient;
    notifications: INotificationClient;
    warn: Warn;
  },
  action: Action,
  id: string,
  correlationId: string
) {
  const loan = await loans.findForHandover(id);
  if (!loan) throw new LoanNotFoundError();
  const { studentEmail, assetTag } = loan;
  async function notify(event: LoanNotification) {
    try {
      await notifications.send(event, correlationId);
    } catch {
      warn({ event: 'notification_failed', kind: event.kind, loanId: id, correlationId });
    }
  }
  const now = new Date().toISOString();
  if (action === 'collect') {
    if (loan.status === 'COLLECTED') return loan;
    if (loan.status !== 'RESERVED') throw new LoanConflictError();
    const collected = await loans.update({
      ...loan,
      status: 'COLLECTED',
      collectedAt: now,
      updatedAt: now,
    });
    if (studentEmail)
      await notify({
        kind: 'collected',
        loanId: id,
        studentEmail,
        assetTag,
        collectedAt: now,
        dueDate: collected.dueDate,
      });
    else warn({ event: 'borrower_email_missing', loanId: id, correlationId, action });
    return collected;
  }

  let recorded = loan;
  if (loan.status === 'RETURNED') {
    if (!loan.releasePending) return loan;
  } else {
    if (!loan.collectedAt || (loan.status !== 'COLLECTED' && loan.status !== 'OVERDUE')) {
      throw new LoanConflictError();
    }
    // Never make a unit available before its physical return is durable.
    recorded = await loans.update({
      ...loan,
      status: 'RETURNED',
      returnedAt: now,
      updatedAt: now,
      releasePending: true,
    });
  }
  try {
    await catalogue.release({
      loanId: id,
      deviceId: recorded.deviceId,
      modelId: recorded.modelId,
      correlationId,
    });
    recorded = await loans.update({
      ...recorded,
      releasePending: false,
      updatedAt: new Date().toISOString(),
    });
  } catch {
    // A lost acknowledgement must not be treated as proof of a successful release.
    throw new ReleasePendingError();
  }
  if (studentEmail && recorded.returnedAt)
    await notify({
      kind: 'returned',
      loanId: id,
      studentEmail,
      assetTag,
      modelId: recorded.modelId,
      returnedAt: recorded.returnedAt,
      releasePending: false,
    });
  else warn({ event: 'borrower_email_missing', loanId: id, correlationId, action });
  return recorded;
}
