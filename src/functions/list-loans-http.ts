import { randomUUID } from 'node:crypto';
import { app, type HttpHandler } from '@azure/functions';
import { listLoans } from '../app/list-loans';
import { getLoanRepository } from '../config/appServices';
import { requireRole } from '../middleware/require-role';

/** Use only the verified access token to choose the caller's loan scope. */
export const listLoansHttp: HttpHandler = async (request, context) => {
  const supplied = request.headers.get('x-correlation-id');
  const correlationId =
    supplied && /^[A-Za-z0-9_-][A-Za-z0-9_.:-]{0,127}$/.test(supplied) ? supplied : randomUUID();
  const guarded = requireRole(
    'student',
    'staff'
  )(async (_req, ctx, user) => {
    try {
      const loans = await listLoans(
        getLoanRepository(),
        user.roles.includes('staff') ? { staff: true } : { studentId: user.subject }
      );
      return { status: 200, jsonBody: loans };
    } catch {
      ctx.error({ event: 'list_loans_failed', correlationId });
      return { status: 503, jsonBody: { error: 'Loan history unavailable' } };
    }
  });
  const result = await guarded(request, context);
  const headers = new Headers(result.headers);
  headers.set('x-correlation-id', correlationId);
  headers.set('Cache-Control', 'no-store');
  return { ...result, headers };
};

app.http('listLoans', {
  methods: ['GET'],
  route: 'loans',
  authLevel: 'anonymous',
  handler: listLoansHttp,
});
