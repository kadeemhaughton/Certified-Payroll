// Server Supabase client bound to the request's cookies. Runs every query as the
// signed-in user, so Row-Level Security is enforced. Used in Server Components
// and route handlers.
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import type { SupabaseClient } from '@supabase/supabase-js';
import { cookies } from 'next/headers';
import type { Database } from '@/lib/db/database.types';
import { authCookieOptions } from './cookie-options';

type CookieToSet = { name: string; value: string; options: CookieOptions };

export async function createSupabaseServerClient(): Promise<SupabaseClient<Database>> {
  const cookieStore = await cookies();
  return createServerClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookieOptions: authCookieOptions,
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet: CookieToSet[]) {
          try {
            cookiesToSet.forEach(({ name, value, options }) => cookieStore.set(name, value, options));
          } catch {
            // setAll was called from a Server Component. The middleware refreshes
            // the session, so this can be safely ignored.
          }
        },
      },
    },
  ) as unknown as SupabaseClient<Database>;
}
