/** Identifies the loan that owns the unit throughout allocation and compensation. */
export interface Allocation {
  modelId: string;
  loanId: string;
  correlationId: string;
}

/** Physical inventory details returned by Catalogue. */
export interface Unit {
  deviceId: string;
  assetTag: string;
}

/** Inventory operations available to Loan, without access to Catalogue storage. */
export interface ICatalogueClient {
  /** Reserve one physical unit or report a stock conflict. */
  allocate(request: Allocation): Promise<Unit>;
  /** Release only the unit belonging to this loan. */
  release(request: Allocation & { deviceId: string }): Promise<void>;
}

/** The model does not exist or is inactive. */
export class UnknownModelError extends Error {}
/** No unit could be reserved for this model. */
export class StockConflictError extends Error {}
