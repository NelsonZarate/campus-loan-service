import {
  type Allocation,
  type ICatalogueClient,
  type Unit,
  StockConflictError,
  UnknownModelError,
} from '../domain/catalogue-client';

/** In-memory inventory for offline reservation tests. */
export class FakeCatalogueClient implements ICatalogueClient {
  private readonly owners = new Map<string, string>();
  constructor(private readonly units: (Unit & { modelId: string })[]) {}

  /** Inspect stock without changing it or exposing the mutable ownership map. */
  inventory(modelId: string) {
    return this.units
      .filter((unit) => unit.modelId === modelId)
      .map(({ deviceId }) => ({ deviceId, loanId: this.owners.get(deviceId) ?? null }));
  }

  /** Repeated allocation for one loan returns the same unit. */
  async allocate({ loanId, modelId }: Allocation) {
    const candidates = this.units.filter((u) => u.modelId === modelId);
    if (!candidates.length) throw new UnknownModelError();
    const unit =
      candidates.find((u) => this.owners.get(u.deviceId) === loanId) ??
      candidates.find((u) => !this.owners.has(u.deviceId));
    if (!unit) throw new StockConflictError();
    this.owners.set(unit.deviceId, loanId);
    return { deviceId: unit.deviceId, assetTag: unit.assetTag };
  }

  /** Reject attempts to release another loan's unit. */
  async release({ deviceId, loanId, modelId }: Allocation & { deviceId: string }) {
    if (
      !this.units.some((u) => u.modelId === modelId && u.deviceId === deviceId) ||
      this.owners.get(deviceId) !== loanId
    )
      throw new StockConflictError();
    this.owners.delete(deviceId);
  }
}
