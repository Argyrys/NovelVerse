"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { signOut } from "@/lib/auth-client";
import { Languages, LogOut, ShieldCheck, User as UserIcon, LayoutDashboard } from "lucide-react";

type Props = {
  user: {
    name: string;
    email: string;
    image: string | null;
    role: string;
  };
  /** Resolved server-side from the effective permission set. */
  canModerate?: boolean;
  canAdmin?: boolean;
};

/** Account menu for authenticated users. */
export function UserMenu({ user, canModerate = false, canAdmin = false }: Props) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);

  const initials = user.name
    .split(" ")
    .map((part) => part[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();

  function handleSignOut() {
    startTransition(async () => {
      try {
        await signOut();
        setOpen(false);
        toast.success("Signed out.");
        router.push("/");
        router.refresh();
      } catch {
        toast.error("Could not sign out. Please try again.");
      }
    });
  }

  return (
    <DropdownMenu open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-2 rounded-full border border-[var(--border)] p-0.5 transition-colors hover:border-[var(--primary)]"
          aria-label="Account menu"
        >
          <Avatar className="h-8 w-8">
            {user.image ? <AvatarImage src={user.image} alt="" /> : null}
            <AvatarFallback>{initials || <UserIcon className="h-4 w-4" />}</AvatarFallback>
          </Avatar>
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="truncate normal-case tracking-normal">
          <span className="block truncate text-sm font-medium text-foreground">{user.name}</span>
          <span className="block truncate text-xs font-normal text-[var(--muted-foreground)]">{user.email}</span>
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={pending} onSelect={(e) => e.preventDefault()} asChild>
          <Link href="/explore">
            <UserIcon className="h-4 w-4" aria-hidden /> Browse novels
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem disabled={pending} onSelect={(e) => e.preventDefault()} asChild>
          <Link href="/library">
            <UserIcon className="h-4 w-4" aria-hidden /> My library
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem disabled={pending} onSelect={(e) => e.preventDefault()} asChild>
          <Link href="/author">
            <UserIcon className="h-4 w-4" aria-hidden /> Author studio
          </Link>
        </DropdownMenuItem>
        <DropdownMenuItem disabled={pending} onSelect={(e) => e.preventDefault()} asChild>
          <Link href="/translate">
            <Languages className="h-4 w-4" aria-hidden /> Translation workspace
          </Link>
        </DropdownMenuItem>
        {canModerate ? (
          <DropdownMenuItem disabled={pending} onSelect={(e) => e.preventDefault()} asChild>
            <Link href="/moderation">
              <ShieldCheck className="h-4 w-4" aria-hidden /> Moderation
            </Link>
          </DropdownMenuItem>
        ) : null}
        {canAdmin ? (
          <DropdownMenuItem disabled={pending} onSelect={(e) => e.preventDefault()} asChild>
            <Link href="/admin">
              <LayoutDashboard className="h-4 w-4" aria-hidden /> Admin dashboard
            </Link>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem disabled={pending} onSelect={(e) => e.preventDefault()} asChild>
          <Link href="/me">
            <UserIcon className="h-4 w-4" aria-hidden /> Profile
          </Link>
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem
          disabled={pending}
          onSelect={(event) => {
            event.preventDefault();
            handleSignOut();
          }}
          className="text-[var(--destructive)] focus:text-[var(--destructive)]"
        >
          <LogOut className="h-4 w-4" aria-hidden />
          {pending ? "Signing out…" : "Sign out"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function AuthButtons() {
  return (
    <div className="flex items-center gap-2">
      <Button asChild variant="ghost" size="sm">
        <Link href="/login">Sign in</Link>
      </Button>
      <Button asChild size="sm">
        <Link href="/register">Create account</Link>
      </Button>
    </div>
  );
}
