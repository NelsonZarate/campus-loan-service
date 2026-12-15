import type {
  HttpHandler,
  HttpRequest,
  InvocationContext,
  HttpResponseInit,
} from '@azure/functions';
import {
  createVerifier,
  type Principal,
  type Role,
  type VerifyAccessToken,
} from './verify-access-token';

/** A protected handler receives the verified Auth0 identity alongside the HTTP request. */
export type ProtectedHandler = (
  request: HttpRequest,
  context: InvocationContext,
  user: Principal
) => Promise<HttpResponseInit> | HttpResponseInit;

/** Build a role guard with a shared verifier for all protected functions. */
export function createRoleGuard(verify: VerifyAccessToken) {
  return (first: Role, ...others: Role[]) =>
    (handler: ProtectedHandler): HttpHandler =>
    async (request, context) => {
      const headers = { 'Cache-Control': 'no-store' };
      let user: Principal | null;
      try {
        user = await verify(request.headers.get('authorization'));
      } catch {
        context.error({ event: 'loan_auth_unavailable', invocationId: context.invocationId });
        return { status: 503, headers, jsonBody: { error: 'Authentication unavailable' } };
      }
      if (!user) {
        return {
          status: 401,
          headers: { ...headers, 'WWW-Authenticate': 'Bearer' },
          jsonBody: { error: 'Unauthorized' },
        };
      }
      if (![first, ...others].some((role) => user.roles.includes(role))) {
        return { status: 403, headers, jsonBody: { error: 'Forbidden' } };
      }
      return handler(request, context, user);
    };
}

/** Require at least one of the specified roles before running a loan handler. */
export const requireRole = createRoleGuard(createVerifier());
