import type { Metadata } from 'next';
import Link from 'next/link';
import { Bell, Globe, LogOut, Users } from 'lucide-react';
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
    // Same drawing as app/icon.svg (the favicon)
    <svg viewBox="0 0 512 512" aria-hidden="true">
      <defs>
        <linearGradient id="logo-bg" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#1E293B" />
          <stop offset="1" stopColor="#0F172A" />
        </linearGradient>
        <linearGradient id="logo-accent" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#34D399" />
          <stop offset="1" stopColor="#06B6D4" />
        </linearGradient>
      </defs>
      <rect width="512" height="512" rx="116" fill="url(#logo-bg)" />
      <text
        x="54"
        y="314"
        fontFamily="'Geist Variable', Geist, Inter, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif"
        fontWeight="700"
        fontSize="250"
        letterSpacing="-12"
        fill="#F8FAFC"
      >
        sw
      </text>
      <circle cx="418" cy="300" r="26" fill="url(#logo-accent)" />
      <circle cx="418" cy="300" r="40" fill="none" stroke="#34D399" strokeOpacity="0.35" strokeWidth="6" />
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
                    <>
                      <Link href="/notifications" className="topbar-link">
                        <Bell aria-hidden="true" />
                        Notifications
                      </Link>
                      <Link href="/users" className="topbar-link">
                        <Users aria-hidden="true" />
                        Users
                      </Link>
                    </>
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
