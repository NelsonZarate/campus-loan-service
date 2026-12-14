import type { LoanReservation } from './loan.model';

/** A persisted reservation carries the version required for its next update. */
export type StoredLoan = LoanReservation & { etag: string };

/** A reservation already exists or another request has changed it. */
export class LoanConflictError extends Error {}

/** The reservation no longer exists in this student's partition. */
export class LoanNotFoundError extends Error {}

/** Persistence boundary for reservations owned by the Loan Service. */
export interface ILoanRepository {
  /** Read a single reservation in its student's partition. */
  findById(studentId: string, id: string): Promise<StoredLoan | null>;
  /** Insert once, without overwriting an existing reservation. */
  create(loan: LoanReservation): Promise<StoredLoan>;
  /** Replace only the version previously read. */
  update(loan: StoredLoan): Promise<StoredLoan>;
}
