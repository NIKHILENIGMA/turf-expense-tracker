import 'server-only';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { nextCookies } from 'better-auth/next-js';
import { magicLink } from 'better-auth/plugins';
import { headers } from 'next/headers';
import { Resend } from 'resend';
import { UNAUTHORIZED } from '@/constants/errors';
import { getServerEnv } from '@/env';
import { getDb } from '@/server/db/client';
import { account, session, user, verification } from '@/server/db/schema';
import { DomainError } from '@/server/errors';

/**
 * Builds the server-side Better-Auth instance for organizer authentication.
 * Players never log in (they use public session links); only organizers have accounts.
 */
function createAuth() {
  const env = getServerEnv();
  const googleConfigured = Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);

  return betterAuth({
    secret: env.BETTER_AUTH_SECRET,
    baseURL: env.BETTER_AUTH_URL,
    // Persists users, sessions, OAuth accounts, and magic-link tokens in our PostgreSQL tables.
    database: drizzleAdapter(getDb(), {
      provider: 'pg',
      schema: {
        user,
        session,
        account,
        verification,
      },
    }),
    // Exposes our extra Postgres `user` columns directly on `session.user` so the onboarding
    // gate and API routes do not need a second DB query to read the organizer's UPI details.
    // Note: Drizzle maps `upiVpa` -> `upi_vpa` and `upiPayeeName` -> `upi_payee_name`, so
    // Better-Auth's Drizzle adapter looks up the camelCase Drizzle property keys directly.
    user: {
      additionalFields: {
        upiVpa: {
          type: 'string',
          required: false,
        },
        upiPayeeName: {
          type: 'string',
          required: false,
        },
      },
    },
    // Enable Google OAuth only when credentials are configured in `.env`.
    socialProviders: googleConfigured
      ? {
          google: {
            clientId: env.GOOGLE_CLIENT_ID as string,
            clientSecret: env.GOOGLE_CLIENT_SECRET as string,
          },
        }
      : undefined,
    plugins: [
      // Passwordless email sign-in (15-minute expiry).
      // Sends via Resend when RESEND_API_KEY is set; logs clickable links in local dev otherwise.
      magicLink({
        expiresIn: 900,
        sendMagicLink: async ({ email, url }) => {
          if (env.RESEND_API_KEY) {
            const resend = new Resend(env.RESEND_API_KEY);
            const result = await resend.emails.send({
              from: env.EMAIL_FROM,
              to: email,
              subject: 'Sign in to Turf Expense & Split Tracker',
              html: `<p>Tap the link below to sign in (valid for 15 minutes):</p><p><a href="${url}">Sign in to Turf Tracker</a></p>`,
            });
            if (result.error) {
              throw new Error(`Failed to send magic link email: ${result.error.message}`);
            }
            return;
          }

          if (env.NODE_ENV === 'production') {
            throw new Error('RESEND_API_KEY is required to send magic links in production');
          }

          console.info(`[Magic Link] ${email}: ${url}`);
        },
      }),
      // Ensures Better-Auth sets HTTP-only session cookies cleanly inside Next.js App Router.
      nextCookies(),
    ],
  });
}

export type AuthInstance = ReturnType<typeof createAuth>;

// Cache the instance on globalThis so dev hot-reloads reuse it and static builds do not
// eagerly evaluate runtime env vars on module import.
const globalForAuth = globalThis as {
  __turfAuth?: AuthInstance;
};

export function getAuth(): AuthInstance {
  if (!globalForAuth.__turfAuth) {
    globalForAuth.__turfAuth = createAuth();
  }
  return globalForAuth.__turfAuth;
}

/**
 * Reads the current organizer session from Next.js request cookies.
 * Returns `null` when unauthenticated (used by layouts/pages that decide where to redirect).
 */
export async function getOrganizerSession() {
  const auth = getAuth();
  const requestHeaders = await headers();
  return auth.api.getSession({
    headers: requestHeaders,
  });
}

export type OrganizerSession = NonNullable<Awaited<ReturnType<typeof getOrganizerSession>>>;

/**
 * Auth guard for protected organizer `/api/v1/*` Route Handlers.
 * Throws a 401 `DomainError` when no valid session cookie is present.
 */
export async function requireOrganizer(): Promise<OrganizerSession> {
  const currentSession = await getOrganizerSession();
  if (!currentSession) {
    throw DomainError.from(UNAUTHORIZED, 'Organizer authentication required');
  }
  return currentSession;
}
