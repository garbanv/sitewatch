import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { Notice } from '@/components/Notice';
import { auth } from '@/lib/auth';
import { fmtDateTime } from '@/lib/format';
import { isRole, ROLE_HINT, ROLE_LABEL, ROLES } from '@/lib/roles';
import { requireAdmin } from '@/lib/session';
import { createUser, deleteUser, setUserPassword, setUserRole } from '../actions';

export const dynamic = 'force-dynamic';
export const metadata: Metadata = { title: 'Users' };

function RoleSelect({ id, value }: { id: string; value?: string }) {
  return (
    <select id={id} name="role" defaultValue={value ?? 'viewer'} required>
      {ROLES.map((role) => (
        <option key={role} value={role}>
          {ROLE_LABEL[role]}: {ROLE_HINT[role].toLowerCase()}
        </option>
      ))}
    </select>
  );
}

export default async function UsersPage({ searchParams }: { searchParams: Promise<{ error?: string; saved?: string }> }) {
  const session = await requireAdmin();
  const { error, saved } = await searchParams;
  const { users } = await auth.api.listUsers({
    query: { limit: 500, sortBy: 'createdAt', sortDirection: 'asc' },
    headers: await headers(),
  });

  return (
    <main className="stack">
      <div className="page-head">
        <div>
          <h1>Users</h1>
          <p className="sub">
            Admins manage everything, devs can edit sites, viewers can only look.
          </p>
        </div>
      </div>

      <Notice error={error} saved={saved} />

      <section className="card" aria-labelledby="people">
        <div className="card-head">
          <div>
            <h2 id="people">People</h2>
            <p>
              {users.length} {users.length === 1 ? 'account' : 'accounts'}
            </p>
          </div>
        </div>
        <div className="table-wrap" role="region" aria-label="Users" tabIndex={0}>
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Name</th>
                <th scope="col">Role</th>
                <th scope="col">New password</th>
                <th scope="col">Added</th>
                <th scope="col">
                  <span className="sr-only">Delete</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {users.map((user) => {
                const self = user.id === session.user.id;
                return (
                  <tr key={user.id}>
                    <td>
                      <strong>{user.name}</strong>
                      {self && <span className="muted"> (you)</span>}
                      <div className="muted">{user.email}</div>
                    </td>
                    <td>
                      {self ? (
                        isRole(user.role) ? ROLE_LABEL[user.role] : user.role
                      ) : (
                        <form action={setUserRole.bind(null, user.id)} className="inline-form">
                          <label htmlFor={`role-${user.id}`} className="sr-only">
                            Role for {user.name}
                          </label>
                          <select id={`role-${user.id}`} name="role" defaultValue={user.role ?? 'viewer'}>
                            {ROLES.map((role) => (
                              <option key={role} value={role}>
                                {ROLE_LABEL[role]}
                              </option>
                            ))}
                          </select>
                          <button type="submit" className="btn btn-secondary btn-sm">
                            Save
                          </button>
                        </form>
                      )}
                    </td>
                    <td>
                      <form action={setUserPassword.bind(null, user.id)} className="inline-form">
                        <label htmlFor={`pw-${user.id}`} className="sr-only">
                          New password for {user.name}
                        </label>
                        <input
                          id={`pw-${user.id}`}
                          name="password"
                          type="password"
                          minLength={10}
                          required
                          autoComplete="new-password"
                          placeholder="10+ characters"
                        />
                        <button type="submit" className="btn btn-secondary btn-sm">
                          Set
                        </button>
                      </form>
                    </td>
                    <td>{fmtDateTime(user.createdAt.toISOString())}</td>
                    <td className="r">
                      {!self && (
                        <form action={deleteUser.bind(null, user.id)}>
                          <button type="submit" className="btn btn-danger btn-sm">
                            Delete
                          </button>
                        </form>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card" aria-labelledby="add-user">
        <div className="card-head">
          <div>
            <h2 id="add-user">Add a user</h2>
            <p>Share the password with them yourself; no email is sent.</p>
          </div>
        </div>
        <form action={createUser}>
          <div className="form-grid">
            <div className="field">
              <label htmlFor="u-name">Name</label>
              <input id="u-name" name="name" required maxLength={100} autoComplete="off" />
            </div>
            <div className="field">
              <label htmlFor="u-email">Email</label>
              <input id="u-email" name="email" type="email" required autoComplete="off" />
            </div>
            <div className="field">
              <label htmlFor="u-password">Password</label>
              <input id="u-password" name="password" type="password" required minLength={10} autoComplete="new-password" />
              <span className="hint">At least 10 characters.</span>
            </div>
            <div className="field">
              <label htmlFor="u-role">Role</label>
              <RoleSelect id="u-role" />
            </div>
          </div>
          <div className="card-foot">
            <button type="submit" className="btn btn-primary">
              Add user
            </button>
          </div>
        </form>
      </section>
    </main>
  );
}
