// Shared auth-cookie attributes for every Supabase client (browser, server,
// middleware) so the session cookie is written and read consistently.
//
// `secure` is on in production (the app is served over HTTPS on Vercel). A
// non-Secure auth cookie on an HTTPS origin is unreliable on some browsers,
// notably iOS Safari, where it can fail to persist or be withheld from
// subsequent XHR/fetch requests, which makes the page render once and then
// every client request report "not authenticated". It stays off in local
// development so the cookie is still set over http://localhost.
//
// `httpOnly` is intentionally false: the browser Supabase client must be able
// to read the session to keep it refreshed.
export const authCookieOptions = {
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax',
  httpOnly: false,
  path: '/',
} as const;
