import { redirect } from 'next/navigation';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getSessionUser } from '@/lib/db/queries';
import { LoginForm } from './LoginForm';

// Read the session per request so an already signed-in user is sent into the app
// instead of being shown the sign-in form again.
export const dynamic = 'force-dynamic';

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const supabase = await createSupabaseServerClient();
  const session = await getSessionUser(supabase);
  if (session) redirect('/payroll');
  const { error } = await searchParams;
  return <LoginForm initialError={error ?? null} />;
}
