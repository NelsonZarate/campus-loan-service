import { it, expect, vi } from 'vitest';
import { HttpCatalogueClient } from './http-catalogue-client';
import { StockConflictError, UnknownModelError } from '../domain/catalogue-client';

const config = {
  CATALOGUE_SERVICE_URL: 'https://catalogue.example.org',
  INTERNAL_SERVICE_KEY: 'test',
};
const request = { modelId: 'eos-r6', loanId: 'loan1', correlationId: 'test-id' };
const unit = { deviceId: 'camera', modelId: 'eos-r6', assetTag: 'A1' };
it.each(['https://catalogue.example.org', 'http://localhost:7071/api/'])(
  'uses the internal contract at %s',
  async (url) => {
    const send = vi
      .fn()
      .mockResolvedValueOnce(Response.json({ ...unit, currentLoanId: 'loan1', status: 'reserved' }))
      .mockResolvedValueOnce(Response.json({ ...unit, currentLoanId: null, status: 'available' }));
    const client = new HttpCatalogueClient({ ...config, CATALOGUE_SERVICE_URL: url }, send);
    expect(await client.allocate(request)).toEqual({ deviceId: 'camera', assetTag: 'A1' });
    await client.release({ ...request, deviceId: 'camera' });
    const base = new URL(url).origin + '/api/internal';
    const common = {
      headers: {
        'Content-Type': 'application/json',
        'x-service-key': 'test',
        'x-correlation-id': 'test-id',
      },
      redirect: 'error',
    };
    expect(send).toHaveBeenNthCalledWith(
      1,
      base + '/models/eos-r6/allocate',
      expect.objectContaining({
        ...common,
        method: 'POST',
        body: JSON.stringify({ loanId: 'loan1' }),
      })
    );
    expect(send).toHaveBeenNthCalledWith(
      2,
      base + '/units/camera',
      expect.objectContaining({
        ...common,
        method: 'PATCH',
        body: JSON.stringify({ action: 'release', modelId: 'eos-r6', loanId: 'loan1' }),
      })
    );
  }
);
it('rejects remote HTTP and missing keys', () => {
  expect(
    () => new HttpCatalogueClient({ ...config, CATALOGUE_SERVICE_URL: 'http://example.org' })
  ).toThrow();
  expect(() => new HttpCatalogueClient({ ...config, INTERNAL_SERVICE_KEY: '' })).toThrow();
});
it('distinguishes model and stock errors from service failures', async () => {
  const send = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(new Response(null, { status: 409 }))
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(
      Response.json({ ...unit, status: 'reserved', currentLoanId: 'another' })
    );
  const client = new HttpCatalogueClient(config, send);
  await expect(client.allocate(request)).rejects.toThrow(UnknownModelError);
  await expect(client.allocate(request)).rejects.toThrow(StockConflictError);
  await expect(client.allocate(request)).rejects.toThrow('Catalogue request failed');
  await expect(client.allocate(request)).rejects.toThrow('Invalid allocation response');
});
