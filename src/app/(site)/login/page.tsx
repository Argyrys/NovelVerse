import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/modules/auth/session";
import { isGoogleAuthEnabled } from "@/server/auth/auth";
import { AuthForm } from "@/components/auth/auth-form";
import { Logo } from "@/components/brand/logo";

export const metadata: Metadata = { title: "Sign in" };

export default async function LoginPage() {
  const user = await getCurrentUser();
  if (user) redirect("/");

  return (
    <div className="mx-auto flex min-h-[75vh] max-w-7xl flex-col items-center justify-center px-4 py-12 sm:px-6">
      <div className="w-full max-w-md rounded-xl border border-[var(--border)] bg-[var(--surface)] p-7 shadow-2xl shadow-black/40">
        <div className="mb-6 flex flex-col items-center text-center">
          <Logo compact />
          <h1 className="mt-4 font-display text-2xl font-semibold text-foreground">Welcome back</h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Sign in to continue reading, bookmarking and publishing.
          </p>
        </div>

        <AuthForm mode="login" googleEnabled={isGoogleAuthEnabled} />

        <p className="mt-6 text-center text-xs leading-relaxed text-[var(--muted-foreground)]">
          Your credentials are handled by our authentication provider and are never stored in plain
          text.
        </p>
      </div>
    </div>
  );
}
