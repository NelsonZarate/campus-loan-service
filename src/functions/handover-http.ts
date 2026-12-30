import { randomUUID } from 'node:crypto';
import { app, type HttpHandler } from '@azure/functions';
import { handover, ReleasePendingError, type Action } from '../app/handover';
import { getHandoverServices } from '../config/appServices';
import { LoanConflictError, LoanNotFoundError } from '../domain/loan-repo';
import { requireRole } from '../middleware/require-role';

const identifier = /^[A-Za-z0-9_-][A-Za-z0-9_.:-]{0,127}$/;

/** Only verified staff can use a loan ID to change a handover. */
function handler(action: Action): HttpHandler {
  return async (request, context) => {
    const supplied = request.headers.get('x-correlation-id');
    const correlationId = supplied && identifier.test(supplied) ? supplied : randomUUID();
    const guarded = requireRole('staff')(async (req, ctx) => {
      const id = req.params.id;
      if (!id || !identifier.test(id))
        return { status: 400, jsonBody: { error: 'Invalid loan ID' } };
      try {
        const { modelId, deviceId, status, reservedAt, dueDate, collectedAt, returnedAt } =
          await handover(
            getHandoverServices(details => ctx.warn(details)),
            action,
            id,
            correlationId
          );
        return {
          status: 200,
          jsonBody: { id, modelId, deviceId, status, reservedAt, dueDate, collectedAt, returnedAt },
        };
      } catch (error) {
        if (error instanceof LoanNotFoundError)
          return { status: 404, jsonBody: { error: 'Loan not found' } };
        if (error instanceof LoanConflictError)
          return { status: 409, jsonBody: { error: 'Loan state conflict' } };
        const pending = error instanceof ReleasePendingError;
        ctx.error({
          event: pending ? 'loan_release_pending' : 'handover_failed',
          action,
          loanId: id,
          correlationId,
        });
        return {
          status: 503,
          jsonBody: {
            error: pending ? 'Return recorded, stock update pending' : 'Handover unavailable',
          },
        };
      }
    });
    const result = await guarded(request, context);
    const headers = new Headers(result.headers);
    headers.set('x-correlation-id', correlationId);
    headers.set('Cache-Control', 'no-store');
    return { ...result, headers };
  };
}

export const collectLoanHttp = handler('collect');
export const returnLoanHttp = handler('return');

app.http('collectLoan', {
  methods: ['PATCH'],
  route: 'loans/{id}/collect',
  authLevel: 'anonymous',
  handler: collectLoanHttp,
});
app.http('returnLoan', {
  methods: ['PATCH'],
  route: 'loans/{id}/return',
  authLevel: 'anonymous',
  handler: returnLoanHttp,
});
