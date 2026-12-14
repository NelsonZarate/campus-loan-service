import type { LoanServices } from '../app/services';
import { CosmosLoanRepository, openLoanContainer } from '../infra/cosmos-loan-repo';

let services: LoanServices | undefined;

/** Reuse the Cosmos client across invocations, leaving liveness independent of storage. */
export function getLoanServices(): LoanServices {
  return (services ??= { loans: new CosmosLoanRepository(openLoanContainer()) });
}
