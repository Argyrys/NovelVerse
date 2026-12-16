import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/modules/auth/session";
import { isGoogleAuthEnabled } from "@/server/auth/auth";
import { AuthForm } from "@/components/auth/auth-form";
import { Logo } from "@/components/brand/logo";

export const metadata: Metadata = { title: "Create account" };

export default async function RegisterPage() {
  const user = await getCurrentUser();
  if (user) redirect("/");

  return (
    <div className="mx-auto flex min-h-[75vh] max-w-7xl flex-col items-center justify-center px-4 py-12 sm:px-6">
      <div className="w-full max-w-md rounded-xl border border-[var(--border)] bg-[var(--surface)] p-7 shadow-2xl shadow-black/40">
        <div className="mb-6 flex flex-col items-center text-center">
          <Logo compact />
          <h1 className="mt-4 font-display text-2xl font-semibold text-foreground">
            Join NovelVerse
          </h1>
          <p className="mt-1 text-sm text-[var(--muted-foreground)]">
            Read, track, review and — when you are ready — publish.
          </p>
        </div>

        <AuthForm mode="register" googleEnabled={isGoogleAuthEnabled} />

        <ul className="mt-6 space-y-1.5 text-xs text-[var(--muted-foreground)]">
          <li>· Sync reading progress across devices</li>
          <li>· Bookmarks, reading lists and notifications</li>
          <li>· Publish original novels from the author studio</li>
        </ul>
      </div>
    </div>
  );
}
