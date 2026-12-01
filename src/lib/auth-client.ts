'use client';

import { inferAdditionalFields, magicLinkClient } from 'better-auth/client/plugins';
import { createAuthClient } from 'better-auth/react';
import type { AuthInstance } from '@/server/auth';

/**
 * Browser-side Better-Auth client configured with passwordless magic-link sign-in
 * and inferred organizer profile fields (`upiVpa`, `upiPayeeName`).
 */
export const authClient = createAuthClient({
  plugins: [magicLinkClient(), inferAdditionalFields<AuthInstance>()],
});

export const { signIn, signOut, useSession } = authClient;
