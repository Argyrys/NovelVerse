"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { authClient } from "@/lib/auth-client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";

type Mode = "login" | "register";

/**
 * Email/password authentication form (Better Auth). Google sign-in is only
 * rendered when the server reports that OAuth credentials are configured.
 */
export function AuthForm({ mode, googleEnabled }: { mode: Mode; googleEnabled: boolean }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");

  const isRegister = mode === "register";

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();

    if (isRegister) {
      if (password.length < 8) {
        toast.error("Password must be at least 8 characters.");
        return;
      }
      if (password !== confirm) {
        toast.error("Passwords do not match.");
        return;
      }
      if (name.trim().length < 2) {
        toast.error("Please enter your name.");
        return;
      }
    }

    startTransition(async () => {
      try {
        if (isRegister) {
          const { error } = await authClient.signUp.email({
            name: name.trim(),
            email: email.trim(),
            password,
          });
          if (error) {
            toast.error(error.message ?? "Could not create the account.");
            return;
          }
          toast.success("Account created — welcome to NovelVerse.");
        } else {
          const { error } = await authClient.signIn.email({
            email: email.trim(),
            password,
          });
          if (error) {
            toast.error(error.message ?? "Could not sign in.");
            return;
          }
          toast.success("Signed in.");
        }
        router.push("/");
        router.refresh();
      } catch {
        toast.error("Unexpected error. Please try again.");
      }
    });
  }

  function handleGoogle() {
    startTransition(async () => {
      const { error } = await authClient.signIn.social({
        provider: "google",
        callbackURL: "/",
      });
      if (error) toast.error(error.message ?? "Google sign-in failed.");
    });
  }

  return (
    <div className="w-full max-w-md">
      <form onSubmit={handleSubmit} className="space-y-4">
        {isRegister && (
          <div className="space-y-1.5">
            <Label htmlFor="name">Display name</Label>
            <Input
              id="name"
              name="name"
              autoComplete="name"
              required
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="How you appear on NovelVerse"
            />
          </div>
        )}

        <div className="space-y-1.5">
          <Label htmlFor="email">Email</Label>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="you@example.com"
          />
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete={isRegister ? "new-password" : "current-password"}
            required
            minLength={8}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder={isRegister ? "At least 8 characters" : "Your password"}
          />
        </div>

        {isRegister && (
          <div className="space-y-1.5">
            <Label htmlFor="confirm">Confirm password</Label>
            <Input
              id="confirm"
              name="confirm"
              type="password"
              autoComplete="new-password"
              required
              value={confirm}
              onChange={(event) => setConfirm(event.target.value)}
              placeholder="Repeat your password"
            />
          </div>
        )}

        <Button type="submit" className="w-full" size="lg" disabled={pending}>
          {pending && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
          {isRegister ? "Create account" : "Sign in"}
        </Button>
      </form>

      {googleEnabled && (
        <>
          <div className="my-5 flex items-center gap-3">
            <Separator className="flex-1" />
            <span className="text-xs uppercase tracking-wider text-[var(--muted-foreground)]">or</span>
            <Separator className="flex-1" />
          </div>
          <Button type="button" variant="outline" className="w-full" size="lg" onClick={handleGoogle} disabled={pending}>
            <svg viewBox="0 0 24 24" className="h-4 w-4" aria-hidden>
              <path
                fill="currentColor"
                d="M21.35 11.1H12v2.98h5.35c-.23 1.4-1.66 4.1-5.35 4.1-3.22 0-5.85-2.66-5.85-5.94S8.78 6.2 12 6.2c1.83 0 3.06.78 3.76 1.45l2.56-2.47C16.6 3.5 14.5 2.6 12 2.6 6.98 2.6 2.9 6.66 2.9 11.64S6.98 20.6 12 20.6c5.73 0 9.54-4.02 9.54-9.68 0-.65-.07-1.14-.19-1.82Z"
              />
            </svg>
            Continue with Google
          </Button>
        </>
      )}

      <p className="mt-6 text-center text-sm text-[var(--muted-foreground)]">
        {isRegister ? (
          <>
            Already have an account?{" "}
            <Link href="/login" className="text-[var(--primary)] hover:underline">
              Sign in
            </Link>
          </>
        ) : (
          <>
            New to NovelVerse?{" "}
            <Link href="/register" className="text-[var(--primary)] hover:underline">
              Create an account
            </Link>
          </>
        )}
      </p>
    </div>
  );
}
