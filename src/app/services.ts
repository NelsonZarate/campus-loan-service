import type { ILoanRepository } from '../domain/loan-repo';
import type { ICatalogueClient } from '../domain/catalogue-client';

/** Dependencies shared by reservation use cases. */
export interface LoanServices {
  loans: ILoanRepository;
  catalogue: ICatalogueClient;
}
