"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Save, RotateCcw } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/cn";
import type { RoleMatrixDTO } from "@/modules/admin/types";

const ROLES = ["READER", "AUTHOR", "TRANSLATOR", "MODERATOR", "ADMIN"] as const;

/**
 * Permission matrix editor: checkboxes per role × permission, one save per
 * role. Saving replaces the role's persisted grants (the API validates every
 * key), and the server invalidates its permission cache immediately.
 */
export function RoleEditor({ matrix }: { matrix: RoleMatrixDTO }) {
  const router = useRouter();
  const [draft, setDraft] = useState<Record<string, string[]>>(() =>
    Object.fromEntries(ROLES.map((role) => [role, matrix.roles[role]?.grants ?? []])),
  );
  const [saving, setSaving] = useState<string | null>(null);

  const dirtyRoles = useMemo(
    () =>
      ROLES.filter((role) => {
        const saved = new Set<string>(matrix.roles[role]?.grants ?? []);
        const current = new Set(draft[role] ?? []);
        if (saved.size !== current.size) return true;
        for (const key of current) if (!saved.has(key)) return true;
        return false;
      }),
    [draft, matrix],
  );

  function toggle(role: string, key: string) {
    setDraft((prev) => {
      const set = new Set(prev[role] ?? []);
      if (set.has(key)) set.delete(key);
      else set.add(key);
      return { ...prev, [role]: [...set] };
    });
  }

  async function save(role: string) {
    setSaving(role);
    try {
      const response = await fetch(`/api/admin/roles/${role}`, {
        method: "PUT",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ permissions: draft[role] ?? [] }),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok || !payload?.success) {
        throw new Error(payload?.error?.message ?? "Save failed.");
      }
      toast.success(`${role} permissions saved.`);
      router.refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Save failed.");
    } finally {
      setSaving(null);
    }
  }

  function reset(role: string) {
    setDraft((prev) => ({ ...prev, [role]: matrix.roles[role]?.grants ?? [] }));
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-[var(--muted-foreground)]">
          Ticking a box persists a grant for that role; unticking revokes it. Empty sets fall back to the
          built-in defaults so a role can never be locked out entirely.
        </p>
        {dirtyRoles.length > 0 ? (
          <Badge variant="gold">Unsaved: {dirtyRoles.join(", ")}</Badge>
        ) : null}
      </div>

      <div className="overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--surface)]">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-[var(--border)] text-left">
              <th className="px-4 py-3 text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                Permission
              </th>
              {ROLES.map((role) => (
                <th
                  key={role}
                  className="px-3 py-3 text-center text-xs font-semibold uppercase tracking-wider text-[var(--muted-foreground)]"
                >
                  <span className="flex flex-col items-center gap-1">
                    {role}
                    <Badge variant={matrix.roles[role]?.source === "database" ? "gold" : "muted"}>
                      {matrix.roles[role]?.source === "database" ? "custom" : "default"}
                    </Badge>
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {matrix.permissions.map((permission) => (
              <tr key={permission.key} className="border-b border-[var(--border)] last:border-0">
                <td className="px-4 py-2.5">
                  <p className="font-mono text-xs text-foreground">{permission.key}</p>
                  <p className="text-xs text-[var(--muted-foreground)]">{permission.description}</p>
                </td>
                {ROLES.map((role) => {
                  const checked = (draft[role] ?? []).includes(permission.key);
                  return (
                    <td key={role} className="px-3 py-2.5 text-center">
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggle(role, permission.key)}
                        aria-label={`${permission.key} for ${role}`}
                        className="h-4 w-4 cursor-pointer accent-[var(--primary)]"
                      />
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-wrap gap-2">
        {ROLES.map((role) => {
          const dirty = dirtyRoles.includes(role);
          return (
            <div key={role} className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-2">
              <span className={cn("text-sm font-medium", dirty ? "text-[var(--secondary)]" : "text-[var(--muted-foreground)]")}>
                {role} · {(draft[role] ?? []).length} granted
              </span>
              <Button size="sm" onClick={() => void save(role)} disabled={saving !== null || !dirty}>
                <Save className="h-3.5 w-3.5" aria-hidden />
                {saving === role ? "Saving…" : "Save"}
              </Button>
              {dirty ? (
                <Button size="sm" variant="ghost" onClick={() => reset(role)} disabled={saving !== null}>
                  <RotateCcw className="h-3.5 w-3.5" aria-hidden /> Reset
                </Button>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
