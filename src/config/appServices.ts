import { HttpNotificationClient } from '../infra/http-notification-client';
import { ResilientNotificationClient, type Warn } from '../app/resilient-notification-client';
import type { LoanServices } from '../app/services';
import { HttpCatalogueClient } from '../infra/http-catalogue-client';
import { CosmosLoanRepository, openLoanContainer } from '../infra/cosmos-loan-repo';

let repository: CosmosLoanRepository | undefined;

/** Listing loans needs Cosmos DB only, even when the Catalogue is unavailable. */
export function getLoanRepository() {
  return (repository ??= new CosmosLoanRepository(openLoanContainer()));
}

let services: LoanServices | undefined;

/** Reuse the Cosmos client across invocations, leaving liveness independent of storage. */
export function getLoanServices(): LoanServices {
  return (services ??= {
    loans: getLoanRepository(),
    catalogue: new HttpCatalogueClient(),
  });
}

/** Staff handovers also need a lookup across student partitions. */
export function getHandoverServices(warn: Warn) {
  return {
    loans: getLoanRepository(),
    catalogue: getLoanServices().catalogue,
    notifications: new ResilientNotificationClient(new HttpNotificationClient(), warn),
    warn,
  };
}
