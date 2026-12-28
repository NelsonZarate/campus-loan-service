import type { ICatalogueClient } from '../domain/catalogue-client';
import { LoanConflictError, LoanNotFoundError, type HandoverRepository } from '../domain/loan-repo';

export type Action = 'collect' | 'return';

/** The handover is durable but the inventory update still needs confirmation. */
export class ReleasePendingError extends Error {}

/** Record a staff handover with optimistic concurrency and stable timestamps on retry. */
export async function handover(
  { loans, catalogue }: { loans: HandoverRepository; catalogue: ICatalogueClient },
  action: Action,
  id: string,
  correlationId: string
) {
  const loan = await loans.findForHandover(id);
  if (!loan) throw new LoanNotFoundError();
  const now = new Date().toISOString();
  if (action === 'collect') {
    if (loan.status === 'COLLECTED') return loan;
    if (loan.status !== 'RESERVED') throw new LoanConflictError();
    return loans.update({ ...loan, status: 'COLLECTED', collectedAt: now, updatedAt: now });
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
    return await loans.update({
      ...recorded,
      releasePending: false,
      updatedAt: new Date().toISOString(),
    });
  } catch {
    // A lost acknowledgement must not be treated as proof of a successful release.
    throw new ReleasePendingError();
  }
}
