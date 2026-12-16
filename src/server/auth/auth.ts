import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { nextCookies } from "better-auth/next-js";
import { prisma } from "@/server/db/prisma";

/**
 * Better Auth instance.
 *
 * - Email/password is always enabled.
 * - Google OAuth is registered only when credentials are configured, so the
 *   UI can hide the button instead of showing a broken flow.
 * - Roles are never taken from client input: `role` is stored on the user row
 *   with a server-side default and re-read from the database on every
 *   authorization decision (see src/modules/auth/permissions.ts).
 */

const googleConfigured =
  Boolean(process.env.GOOGLE_CLIENT_ID) && Boolean(process.env.GOOGLE_CLIENT_SECRET);

export const auth = betterAuth({
  appName: "NovelVerse",
  baseURL: process.env.BETTER_AUTH_URL ?? process.env.RENDER_EXTERNAL_URL ?? "http://localhost:3000",
  secret: process.env.BETTER_AUTH_SECRET ?? "dev-only-secret-change-me",
  database: prismaAdapter(prisma, { provider: "postgresql" }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    maxPasswordLength: 128,
    requireEmailVerification: false,
  },
  ...(googleConfigured
    ? {
        socialProviders: {
          google: {
            clientId: process.env.GOOGLE_CLIENT_ID as string,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET as string,
          },
        },
      }
    : {}),
  // Never trust client-provided privileged fields on sign-up.
  user: {
    additionalFields: {
      role: { type: "string", defaultValue: "READER", required: false, input: false, returned: true },
      username: { type: "string", required: false, input: true, returned: true },
    },
  },
  rateLimit: {
    enabled: true,
    window: 60,
    max: 60,
    customRules: {
      "/sign-in/email": { window: 60, max: 10 },
      "/sign-up/email": { window: 60, max: 5 },
    },
  },
  plugins: [nextCookies()],
});

export const isGoogleAuthEnabled = googleConfigured;

export type Session = typeof auth.$Infer.Session;
