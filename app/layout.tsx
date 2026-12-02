import type { Metadata } from 'next';
import './globals.css';
import { createSupabaseServerClient } from '@/lib/supabase/server';
import { getSessionUser, type SessionUser } from '@/lib/db/queries';
import { AppHeader } from '@/components/AppHeader';

export const metadata: Metadata = {
  title: 'Plumbline',
  description: 'Certified payroll and California public works compliance',
};

// The header reads the signed-in user from cookies, so the layout must render
// per request. This keeps the header from showing a stale (cached) session.
export const dynamic = 'force-dynamic';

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
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap"
          rel="stylesheet"
        />
      </head>
      <body>
        <AppHeader session={session} />
        <main className="container">{children}</main>
      </body>
    </html>
  );
}
