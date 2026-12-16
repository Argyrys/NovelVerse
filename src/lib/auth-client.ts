"use client";

import { createAuthClient } from "better-auth/react";

/**
 * Client-side Better Auth helper. Only used from client components; server
 * code must use `src/modules/auth/session.ts` instead.
 */
export const authClient = createAuthClient({
  baseURL: process.env.NEXT_PUBLIC_SITE_URL,
});

export const { signIn, signUp, signOut, useSession } = authClient;
