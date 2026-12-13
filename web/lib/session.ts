import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { auth, db, type Session } from './auth';
import { canEditSites } from './roles';

export async function getSession(): Promise<Session | null> {
  return auth.api.getSession({ headers: await headers() });
}

/** Signed-in user, or a redirect to the sign-in page. Use in every page and action. */
export async function requireUser(): Promise<Session> {
  const session = await getSession();
  if (!session) redirect('/sign-in');
  return session;
}

/** Admins and devs may add, edit and delete sites. */
export async function requireEditor(): Promise<Session> {
  const session = await requireUser();
  if (!canEditSites(session.user.role)) redirect('/?error=' + encodeURIComponent('Only admins and devs can change sites.'));
  return session;
}

export async function requireAdmin(): Promise<Session> {
  const session = await requireUser();
  if (session.user.role !== 'admin') redirect('/?error=' + encodeURIComponent('Only admins can manage users.'));
  return session;
}

/** True until the first account exists; the setup page uses it to create the first admin. */
export async function needsSetup(): Promise<boolean> {
  const result = await db.query<{ exists: boolean }>('SELECT EXISTS (SELECT 1 FROM "user") AS exists');
  return !result.rows[0]?.exists;
}
