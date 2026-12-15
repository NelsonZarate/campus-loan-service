import type { JWTVerifyGetKey } from 'jose' with { 'resolution-mode': 'import' };

/** Roles recognised by the Loan Service. */
export type Role = 'student' | 'staff';

/** Identity derived only from the verified access token. */
export interface Principal {
  readonly subject: string;
  readonly roles: readonly Role[];
}

/** A missing or invalid bearer token produces no identity. Service errors propagate. */
export type VerifyAccessToken = (header: string | null) => Promise<Principal | null>;

/** Build a verifier with a reusable JWKS resolver. Tests can supply local signing keys. */
export function createVerifier(env = process.env, resolver?: JWTVerifyGetKey): VerifyAccessToken {
  return async (header) => {
    const bearer = header && /^Bearer +([^\s,]+)$/i.exec(header);
    if (!bearer) return null;

    const domain = env.AUTH0_DOMAIN?.trim();
    const audience = env.AUTH0_AUDIENCE?.trim();
    if (!domain || !audience || !/^[a-z0-9.-]+$/i.test(domain)) {
      throw new Error('Invalid Auth0 API configuration');
    }
    const issuer = 'https://' + domain + '/';
    if (env.AUTH0_ISSUER && env.AUTH0_ISSUER.trim().replace(/\/?$/, '/') !== issuer) {
      throw new Error('Inconsistent Auth0 issuer');
    }
    const claim = env.AUTH0_ROLES_CLAIM?.trim() || audience.replace(/\/+$/, '') + '/roles';
    const { createRemoteJWKSet, jwtVerify, errors } = await import('jose');
    resolver ??= createRemoteJWKSet(new URL('.well-known/jwks.json', issuer));
    try {
      const { payload } = await jwtVerify(bearer[1], resolver, {
        issuer,
        audience,
        algorithms: ['RS256'],
        requiredClaims: ['exp', 'sub'],
      });
      if (typeof payload.sub !== 'string' || !payload.sub.trim()) return null;

      const values = payload[claim];
      const roles =
        Array.isArray(values) && values.every((value) => typeof value === 'string')
          ? values.filter((value): value is Role => value === 'student' || value === 'staff')
          : [];
      return { subject: payload.sub, roles };
    } catch (error) {
      if (
        error instanceof errors.JWTInvalid ||
        error instanceof errors.JWSInvalid ||
        error instanceof errors.JWTClaimValidationFailed ||
        error instanceof errors.JWTExpired ||
        error instanceof errors.JOSEAlgNotAllowed ||
        error instanceof errors.JOSENotSupported ||
        error instanceof errors.JWKSNoMatchingKey ||
        error instanceof errors.JWSSignatureVerificationFailed
      )
        return null;
      throw error;
    }
  };
}
