import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Notice } from '@/components/Notice';
import { getSession, needsSetup } from '@/lib/session';
import { signIn } from '../actions';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Sign in' };

export default async function SignInPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (await needsSetup()) redirect('/setup');
  if (await getSession()) redirect('/');
  const { error } = await searchParams;

  return (
    <main className="auth-card stack">
      <Notice error={error} />
      <form action={signIn} className="card">
        <div className="card-head">
          <div>
            <h1>Sign in</h1>
            <p>Accounts are created by an admin.</p>
          </div>
        </div>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" name="email" type="email" required autoComplete="username" autoFocus />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input id="password" name="password" type="password" required autoComplete="current-password" />
          </div>
        </div>
        <div className="card-foot">
          <button type="submit" className="btn btn-primary">
            Sign in
          </button>
        </div>
      </form>
    </main>
  );
}
