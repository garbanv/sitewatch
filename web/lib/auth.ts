import { betterAuth } from 'better-auth';
import { nextCookies } from 'better-auth/next-js';
import { admin } from 'better-auth/plugins';
import { Pool } from 'pg';
import { ac, roles } from './roles';

// One pool for the whole Next.js server, kept across hot reloads in development
const globalForDb = globalThis as unknown as { sitewatchAuthPool?: Pool };
export const db =
  globalForDb.sitewatchAuthPool ?? new Pool({ connectionString: process.env.DATABASE_URL, max: 5 });
if (process.env.NODE_ENV !== 'production') globalForDb.sitewatchAuthPool = db;

export const auth = betterAuth({
  appName: 'SiteWatch',
  database: db,
  emailAndPassword: {
    enabled: true,
    // Accounts are created by admins (or on the one-time setup page), never by visitors
    disableSignUp: true,
    minPasswordLength: 10,
  },
  session: {
    expiresIn: 60 * 60 * 24 * 30, // 30 days
    updateAge: 60 * 60 * 24, // refreshed once a day while in use
  },
  plugins: [
    admin({ ac, roles, defaultRole: 'viewer', adminRoles: ['admin'] }),
    nextCookies(), // must stay last: lets server actions set the session cookie
  ],
});

export type Session = typeof auth.$Infer.Session;
