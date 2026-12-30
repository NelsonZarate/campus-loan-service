/** Read only the authenticated borrower's verified email. Profile outages must not prevent booking. */
export async function verifiedBorrowerEmail(
  authorization: string | null,
  subject: string
): Promise<string | undefined> {
  const domain = process.env.AUTH0_DOMAIN?.trim();
  if (!authorization || !domain || !/^[a-z0-9.-]+$/i.test(domain)) return;
  const response = await fetch('https://' + domain + '/userinfo', {
    headers: { authorization },
    redirect: 'error',
    signal: AbortSignal.timeout(2000),
  });
  if (!response.ok) throw new Error('Profile unavailable');
  const profile = await response.json();
  if (
    profile?.sub === subject &&
    profile.email_verified === true &&
    typeof profile.email === 'string' &&
    profile.email.length <= 254 &&
    /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(profile.email)
  )
    return profile.email;
}
