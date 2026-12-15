import {
  type Allocation,
  type ICatalogueClient,
  StockConflictError,
  UnknownModelError,
} from '../domain/catalogue-client';

/** Calls Catalogue with a service credential. HTTP is allowed only on loopback. */
export class HttpCatalogueClient implements ICatalogueClient {
  private readonly base: string;
  private readonly key: string;

  constructor(
    env = process.env,
    private readonly send = fetch
  ) {
    const url = new URL(env.CATALOGUE_SERVICE_URL ?? '');
    const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (
      (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      !/^\/(api\/?)?$/.test(url.pathname)
    )
      throw new Error('Invalid Catalogue URL');
    const key = env.INTERNAL_SERVICE_KEY;
    if (!key?.trim() || key.trim() === 'change-in-ci-or-tfvars')
      throw new Error('Missing service key');
    this.key = key;
    this.base = url.origin + '/api/internal';
  }

  private async call(method: string, path: string, correlationId: string, body: object) {
    const response = await this.send(this.base + path, {
      method,
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: {
        'Content-Type': 'application/json',
        'x-service-key': this.key,
        'x-correlation-id': correlationId,
      },
      body: JSON.stringify(body),
    });
    if (method === 'POST' && response.status === 409) throw new StockConflictError();
    if (method === 'POST' && response.status === 404) throw new UnknownModelError();
    if (response.status !== 200) throw new Error('Catalogue request failed');
    return (await response.json()) as Record<string, unknown>;
  }

  /** Ask Catalogue to choose a unit and confirm the assigned loan. */
  async allocate({ modelId, loanId, correlationId }: Allocation) {
    const data = await this.call(
      'POST',
      '/models/' + encodeURIComponent(modelId) + '/allocate',
      correlationId,
      { loanId }
    );
    const { deviceId, assetTag } = data;
    if (
      data.modelId !== modelId ||
      data.currentLoanId !== loanId ||
      data.status !== 'reserved' ||
      typeof deviceId !== 'string' ||
      !deviceId.trim() ||
      typeof assetTag !== 'string' ||
      !assetTag.trim()
    )
      throw new Error('Invalid allocation response');
    return { deviceId, assetTag };
  }

  /** Confirm the unit has returned to available stock. */
  async release({ modelId, deviceId, loanId, correlationId }: Allocation & { deviceId: string }) {
    const data = await this.call('PATCH', '/units/' + encodeURIComponent(deviceId), correlationId, {
      action: 'release',
      modelId,
      loanId,
    });
    if (
      data.deviceId !== deviceId ||
      data.modelId !== modelId ||
      data.status !== 'available' ||
      data.currentLoanId !== null
    )
      throw new Error('Invalid release response');
  }
}
