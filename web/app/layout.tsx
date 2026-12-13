import type { Metadata } from 'next';
import Link from 'next/link';
import { Globe, LogOut, Users } from 'lucide-react';
import { AutoRefresh } from '@/components/AutoRefresh';
import { TIME_ZONE } from '@/lib/format';
import { isRole, ROLE_LABEL } from '@/lib/roles';
import { getSession } from '@/lib/session';
import { signOut } from './actions';
import '@fontsource-variable/geist';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'SiteWatch', template: '%s | SiteWatch' },
  description: 'Uptime, page speed and JavaScript errors for our websites.',
  robots: { index: false, follow: false },
};

function LogoMark() {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true">
      <rect width="32" height="32" rx="9" fill="var(--accent)" />
      <path
        d="M5.5 17.5h5l2.8-7.5 4.4 13 3-8.5h5.8"
        fill="none"
        stroke="var(--on-accent)"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const session = await getSession();
  const role = session?.user.role;
  return (
    <html lang="en">
      <body>
        <header className="topbar">
          <div className="topbar-inner">
            <Link href="/" className="brand">
              <LogoMark />
              SiteWatch
            </Link>
            <div className="topbar-end">
              <span className="tz" title="Times are shown in this time zone">
                <Globe aria-hidden="true" />
                {TIME_ZONE}
              </span>
              {session && (
                <>
                  {role === 'admin' && (
                    <Link href="/users" className="topbar-link">
                      <Users aria-hidden="true" />
                      Users
                    </Link>
                  )}
                  <span className="whoami" title={session.user.email}>
                    {session.user.name}
                    {isRole(role) && <span className="role-tag">{ROLE_LABEL[role]}</span>}
                  </span>
                  <form action={signOut}>
                    <button type="submit" className="topbar-link" title="Sign out">
                      <LogOut aria-hidden="true" />
                      <span className="sr-only">Sign out</span>
                    </button>
                  </form>
                </>
              )}
            </div>
          </div>
        </header>
        {session && <AutoRefresh seconds={30} />}
        <div className="container">{children}</div>
      </body>
    </html>
  );
}
