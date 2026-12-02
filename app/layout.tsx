import type { Metadata } from 'next';
import './globals.css';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getSessionUser, type SessionUser } from '@/lib/db/queries';
import { AppHeader } from '@/components/AppHeader';

export const metadata: Metadata = {
  title: 'Plumbline',
  description: 'Certified payroll and California public works compliance',
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  let session: SessionUser | null = null;
  try {
    const supabase = await createSupabaseServerClient();
    session = await getSessionUser(supabase);
  } catch {
    session = null;
  }

  return (
    <html lang="en">
      <body>
        <AppHeader session={session} />
        <main className="container">{children}</main>
      </body>
    </html>
  );
}
