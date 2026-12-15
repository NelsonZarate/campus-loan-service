import { HttpRequest, InvocationContext } from '@azure/functions';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createRoleGuard } from './require-role';
import { createVerifier, type Role } from './verify-access-token';

const env = {
  AUTH0_DOMAIN: 'tenant.example.org',
  AUTH0_AUDIENCE: 'https://api.example.org/',
  AUTH0_ROLES_CLAIM: 'https://campus.example.org/roles',
};
const issuer = 'https://tenant.example.org/';
const subject = 'auth0|student1';
const context = new InvocationContext();
let guard: ReturnType<typeof createRoleGuard>;
let sign: (claims?: Record<string, unknown>, wrongKey?: boolean) => Promise<string>;
let verifyDefault: ReturnType<typeof createVerifier>;

beforeAll(async () => {
  const { SignJWT, generateKeyPair, exportJWK, createLocalJWKSet } = await import('jose');
  const pair = await generateKeyPair('RS256');
  const other = await generateKeyPair('RS256');
  const jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: 'test' }] });
  guard = createRoleGuard(createVerifier(env, jwks));
  verifyDefault = createVerifier({ ...env, AUTH0_ROLES_CLAIM: '' }, jwks);
  sign = async (claims = {}, wrongKey = false) => {
    const jwt = await new SignJWT({
      sub: subject,
      iss: issuer,
      aud: env.AUTH0_AUDIENCE,
      exp: Math.floor(Date.now() / 1000) + 300,
      [env.AUTH0_ROLES_CLAIM]: ['student'],
      ...claims,
    })
      .setProtectedHeader({ alg: 'RS256', kid: 'test' })
      .sign(wrongKey ? other.privateKey : pair.privateKey);
    return 'Bearer ' + jwt;
  };
});

function request(header?: string) {
  return new HttpRequest({
    url: 'http://localhost:7072/api/loans',
    method: 'POST',
    headers: header ? { Authorization: header, 'x-role': 'staff' } : {},
    body: { string: JSON.stringify({ studentId: 'other', roles: ['staff'] }) },
  });
}

async function check(header?: string, ...roles: [Role, ...Role[]]) {
  const handler = vi.fn(() => ({ status: 200 }));
  const result = await guard(...roles)(handler)(request(header), context);
  if (result?.status !== 200) expect(handler).not.toHaveBeenCalled();
  return { result, handler };
}

describe('Loan Service access control', () => {
  it.each([undefined, 'Basic abc', 'Bearer', 'Bearer not-a-token', 'Bearer a b'])(
    'rejects missing or malformed credentials (%s)',
    async (header) => {
      expect((await check(header, 'student')).result).toMatchObject({
        status: 401,
        headers: { 'WWW-Authenticate': 'Bearer' },
      });
    }
  );

  it.each([
    { iss: 'https://other.example.org/' },
    { aud: 'other' },
    { exp: 1 },
    { exp: undefined },
    { sub: undefined },
    { sub: '  ' },
    { nbf: 4102444800 },
  ])('rejects invalid claims %j', async (claims) => {
    expect((await check(await sign(claims), 'student')).result?.status).toBe(401);
  });

  it('rejects a signature from a different RSA key', async () => {
    expect((await check(await sign({}, true), 'student')).result?.status).toBe(401);
  });

  it('rejects a symmetric signing algorithm', async () => {
    const { SignJWT } = await import('jose');
    const jwt = await new SignJWT({
      sub: subject,
      iss: issuer,
      aud: env.AUTH0_AUDIENCE,
      [env.AUTH0_ROLES_CLAIM]: ['student'],
    })
      .setExpirationTime('5m')
      .setProtectedHeader({ alg: 'HS256' })
      .sign(new Uint8Array(32));
    expect((await check('Bearer ' + jwt, 'student')).result?.status).toBe(401);
  });

  it('passes only the verified subject and roles to the handler', async () => {
    const { handler } = await check(await sign(), 'student');
    expect(handler).toHaveBeenCalledWith(expect.anything(), context, {
      subject,
      roles: ['student'],
    });
  });

  it.each(
    [undefined, [], ['student'], ['STAFF'], 'staff', ['staff', 1]].map((value) => ({ value }))
  )('denies staff access for $value even with spoofed roles', async ({ value }) => {
    const header = await sign({ [env.AUTH0_ROLES_CLAIM]: value, roles: ['staff'] });
    expect((await check(header, 'staff')).result?.status).toBe(403);
  });

  it('allows staff on staff and shared routes but not student-only routes', async () => {
    const header = await sign({ [env.AUTH0_ROLES_CLAIM]: ['staff'] });
    expect((await check(header, 'staff')).result?.status).toBe(200);
    expect((await check(header, 'student', 'staff')).result?.status).toBe(200);
    expect((await check(header, 'student')).result?.status).toBe(403);
  });

  it('supports the default audience namespace with a trailing slash', async () => {
    const header = await sign({ 'https://api.example.org/roles': ['staff'] });
    expect(await verifyDefault(header)).toEqual({ subject, roles: ['staff'] });
  });

  it('fails closed if signing keys cannot be fetched', async () => {
    const failed = createRoleGuard(
      createVerifier(env, async () => {
        throw new Error('offline');
      })
    );
    const handler = vi.fn();
    const ctx = new InvocationContext();
    const log = vi.spyOn(ctx, 'error').mockImplementation(() => {});
    const result = await failed('student')(handler)(request(await sign()), ctx);
    expect(result?.status).toBe(503);
    expect(handler).not.toHaveBeenCalled();
    expect(log).toHaveBeenCalledWith({
      event: 'loan_auth_unavailable',
      invocationId: ctx.invocationId,
    });
  });
});
