// Guards the Vercel Cron routes. Vercel injects "Authorization: Bearer <CRON_SECRET>"
// when the CRON_SECRET env var is set. The compare is timing-safe. With no secret
// configured the guard fails closed (the job is never unguarded).
import { timingSafeEqual } from 'node:crypto';

export function checkCronSecret(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const provided = req.headers.get('authorization') ?? '';
  const expected = `Bearer ${secret}`;
  const a = Buffer.from(provided);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
