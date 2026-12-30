import { verifiedBorrowerEmail } from '../infra/borrower-email';
import { randomUUID } from 'node:crypto';
import { app, type HttpHandler } from '@azure/functions';
import { createReservation, RecoveryError } from '../app/create-reservation';
import { getLoanServices } from '../config/appServices';
import { StockConflictError, UnknownModelError } from '../domain/catalogue-client';
import { LoanConflictError } from '../domain/loan-repo';
import { requireRole } from '../middleware/require-role';

const identifier = /^[A-Za-z0-9_-][A-Za-z0-9_.:-]{0,127}$/;

/** Authenticate before reading the body or opening a database connection. */
export const createReservationHttp: HttpHandler = async (request, context) => {
  const supplied = request.headers.get('x-correlation-id');
  const correlationId = supplied && identifier.test(supplied) ? supplied : randomUUID();
  const guarded = requireRole('student')(async (req, ctx, user) => {
    const body = await req.json().catch(() => null);
    const key = req.headers.get('Idempotency-Key') ?? undefined;
    if (
      !body ||
      typeof body !== 'object' ||
      !('modelId' in body) ||
      Object.keys(body).length !== 1 ||
      typeof body.modelId !== 'string' ||
      !identifier.test(body.modelId) ||
      (key !== undefined && !identifier.test(key))
    ) {
      return { status: 400, jsonBody: { error: 'Invalid reservation request' } };
    }
    try {
      const { loan, created } = await createReservation(getLoanServices(), {
        studentId: user.subject,
        resolveEmail: () =>
          verifiedBorrowerEmail(req.headers.get('authorization'), user.subject).catch(() => {
            ctx.warn({ event: 'borrower_profile_unavailable', correlationId });
            return undefined;
          }),
        modelId: body.modelId,
        correlationId,
        key,
      });
      const { id, modelId, deviceId, status, reservedAt, dueDate } = loan;
      return {
        status: created ? 201 : 200,
        jsonBody: { id, modelId, deviceId, status, reservedAt, dueDate },
      };
    } catch (error) {
      if (error instanceof UnknownModelError)
        return { status: 404, jsonBody: { error: 'Model not found' } };
      if (error instanceof StockConflictError)
        return { status: 409, jsonBody: { error: 'Unit unavailable' } };
      if (error instanceof LoanConflictError)
        return { status: 409, jsonBody: { error: 'Reservation conflict' } };
      ctx.error(
        error instanceof RecoveryError
          ? {
              event: 'reservation_recovery_required',
              correlationId,
              loanId: error.loanId,
              deviceId: error.deviceId,
            }
          : { event: 'reservation_failed', correlationId }
      );
      return { status: 503, jsonBody: { error: 'Reservation service unavailable' } };
    }
  });
  const result = await guarded(request, context);
  const headers = new Headers(result.headers);
  headers.set('x-correlation-id', correlationId);
  headers.set('Cache-Control', 'no-store');
  return { ...result, headers };
};

app.http('createReservation', {
  methods: ['POST'],
  route: 'loans',
  authLevel: 'anonymous',
  handler: createReservationHttp,
});
