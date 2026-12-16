"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Ban, ShieldCheck, UserCheck } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import type { AdminUserDTO } from "@/modules/admin/types";

const ROLE_OPTIONS = ["READER", "AUTHOR", "TRANSLATOR", "MODERATOR", "ADMIN"] as const;

const ROLE_BADGE: Record<string, string> = {
  ADMIN: "bg-[var(--primary)]/15 text-[var(--primary)]",
  MODERATOR: "bg-[var(--secondary)]/15 text-[var(--secondary)]",
  AUTHOR: "bg-emerald-500/15 text-emerald-400",
  TRANSLATOR: "bg-sky-500/15 text-sky-400",
  READER: "bg-[var(--muted-foreground)]/15 text-[var(--muted-foreground)]",
};

async function patchJson(url: string, body: unknown) {
  const response = await fetch(url, {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || !payload?.success) {
    throw new Error(payload?.error?.message ?? "Request failed.");
  }
  return payload.data;
}

/**
 * One row of the admin user directory with inline role/status controls.
 * Self-edits are hidden (the API rejects them) so admins cannot lock
 * themselves out.
 */
export function UserRow({ user, isSelf }: { user: AdminUserDTO; isSelf: boolean }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);

  async function update(body: Record<string, unknown>, successMessage: string) {
    setPending(true);
    try {
      await patchJson(`/api/admin/users/${user.id}`, body);
      toast.success(successMessage);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Update failed.");
    } finally {
      setPending(false);
    }
  }

  async function changeRole(role: string) {
    if (role === user.role) return;
    if (
      role !== "ADMIN" &&
      !window.confirm(`Change ${user.name} from ${user.role} to ${role}?`)
    ) {
      router.refresh();
      return;
    }
    await update({ role }, `${user.name} is now ${role}.`);
  }

  function setStatus(status: "ACTIVE" | "SUSPENDED") {
    if (status === "SUSPENDED" && !window.confirm(`Suspend ${user.name}? Their sessions are revoked immediately.`)) {
      return;
    }
    void update(
      { status },
      status === "SUSPENDED" ? `${user.name} suspended.` : `${user.name} reinstated.`,
    );
  }

  const suspended = user.status === "SUSPENDED";

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-medium text-foreground">
            {user.name}
            {isSelf ? <span className="ml-1 text-xs text-[var(--muted-foreground)]">(you)</span> : null}
          </p>
          <Badge variant="outline" className={cn(ROLE_BADGE[user.role])}>
            {user.role}
          </Badge>
          {suspended ? (
            <Badge variant="destructive">SUSPENDED</Badge>
          ) : (
            <Badge variant="success">ACTIVE</Badge>
          )}
          {user.novelCount > 0 ? (
            <Badge variant="muted">{user.novelCount} novel{user.novelCount > 1 ? "s" : ""}</Badge>
          ) : null}
        </div>
        <p className="truncate text-xs text-[var(--muted-foreground)]">
          {user.email}
          {user.username ? ` · @${user.username}` : ""}
          {" · joined "}
          {new Date(user.createdAt).toLocaleDateString()}
          {user.lastLoginAt ? ` · last seen ${new Date(user.lastLoginAt).toLocaleDateString()}` : " · never signed in"}
        </p>
      </div>

      {isSelf ? (
        <p className="text-xs text-[var(--muted-foreground)]">Your own account</p>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-xs text-[var(--muted-foreground)]">
            Role
            <select
              value={user.role}
              onChange={(event) => void changeRole(event.target.value)}
              disabled={pending}
              className="rounded-md border border-[var(--border)] bg-[var(--background)] px-2 py-1.5 text-xs text-foreground disabled:opacity-60"
            >
              {ROLE_OPTIONS.map((role) => (
                <option key={role} value={role}>
                  {role}
                </option>
              ))}
            </select>
          </label>
          {suspended ? (
            <Button size="sm" variant="outline" onClick={() => setStatus("ACTIVE")} disabled={pending}>
              <UserCheck className="h-3.5 w-3.5" aria-hidden /> Reinstate
            </Button>
          ) : (
            <Button size="sm" variant="outline" onClick={() => setStatus("SUSPENDED")} disabled={pending}>
              <Ban className="h-3.5 w-3.5" aria-hidden /> Suspend
            </Button>
          )}
          {user.role !== "MODERATOR" && user.role !== "ADMIN" ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void update({ role: "MODERATOR" }, `${user.name} is now a moderator.`)}
              disabled={pending}
            >
              <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> Promote moderator
            </Button>
          ) : null}
        </div>
      )}
    </li>
  );
}
