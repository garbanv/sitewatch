import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { Notice } from '@/components/Notice';
import { needsSetup } from '@/lib/session';
import { setupFirstAdmin } from '../actions';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Create the first admin' };

/** Only reachable while there are no accounts. Creates the first admin, who then adds everyone else. */
export default async function SetupPage({ searchParams }: { searchParams: Promise<{ error?: string }> }) {
  if (!(await needsSetup())) redirect('/sign-in');
  const { error } = await searchParams;

  return (
    <main className="auth-card stack">
      <Notice error={error} />
      <form action={setupFirstAdmin} className="card">
        <div className="card-head">
          <div>
            <h1>Welcome to SiteWatch</h1>
            <p>Create the first admin account. Admins add everyone else from the Users page.</p>
          </div>
        </div>
        <div className="form-grid">
          <div className="field">
            <label htmlFor="name">Name</label>
            <input id="name" name="name" required maxLength={100} autoComplete="name" autoFocus />
          </div>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" name="email" type="email" required autoComplete="username" />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input id="password" name="password" type="password" required minLength={10} autoComplete="new-password" />
            <span className="hint">At least 10 characters.</span>
          </div>
        </div>
        <div className="card-foot">
          <button type="submit" className="btn btn-primary">
            Create admin and sign in
          </button>
        </div>
      </form>
    </main>
  );
}
