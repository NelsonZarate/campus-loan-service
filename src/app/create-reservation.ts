import { createHash, randomUUID } from 'node:crypto';
import { LoanConflictError, type StoredLoan } from '../domain/loan-repo';
import type { LoanServices } from './services';

/** Only the verified subject can own a new reservation. */
export interface ReservationRequest {
  studentId: string;
  modelId: string;
  correlationId: string;
  key?: string;
  resolveEmail?: () => Promise<string | undefined>;
}

/** A failed request needs reconciliation before its inventory can be trusted. */
export class RecoveryError extends Error {
  constructor(
    readonly loanId: string,
    readonly deviceId: string
  ) {
    super('Check reservation and stock');
  }
}

/** Reserve for 48 hours and compensate if the reservation could not be saved. */
export async function createReservation(
  { loans, catalogue }: LoanServices,
  { studentId, modelId, correlationId, key, resolveEmail }: ReservationRequest
) {
  const id = key
    ? createHash('sha256')
        .update(JSON.stringify([studentId, key]))
        .digest('hex')
    : randomUUID();
  const replay = (loan: StoredLoan) => {
    if (loan.modelId !== modelId) throw new LoanConflictError('Request key already used');
    return { loan, created: false };
  };
  if (key) {
    const previous = await loans.findById(studentId, id);
    if (previous) return replay(previous);
  }
  const studentEmail = await resolveEmail?.();
  const allocation = { modelId, loanId: id, correlationId };
  const { deviceId, assetTag } = await catalogue.allocate(allocation);
  const now = Date.now();
  const reservedAt = new Date(now).toISOString();
  try {
    const loan = await loans.create({
      id,
      studentId,
      ...(studentEmail ? { studentEmail } : {}),
      modelId,
      deviceId,
      assetTag,
      status: 'RESERVED',
      reservedAt,
      dueDate: new Date(now + 48 * 60 * 60 * 1000).toISOString(),
      collectedAt: null,
      returnedAt: null,
      createdAt: reservedAt,
      updatedAt: reservedAt,
    });
    return { loan, created: true };
  } catch (error) {
    // A timeout or duplicate insert can mean the first write already succeeded.
    let saved: StoredLoan | null;
    try {
      saved = await loans.findById(studentId, id);
      if (!saved || saved.deviceId !== deviceId || saved.modelId !== modelId) {
        await catalogue.release({ ...allocation, deviceId });
      }
    } catch {
      throw new RecoveryError(id, deviceId);
    }
    if (saved) return replay(saved);
    throw error;
  }
}
