import type { ILoanRepository } from '../domain/loan-repo';

/** Dependencies shared by reservation use cases. */
export interface LoanServices {
  loans: ILoanRepository;
}
