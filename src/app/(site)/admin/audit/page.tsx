import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { History } from "lucide-react";
import { getCurrentUser } from "@/modules/auth/session";
import { userHasPermission } from "@/modules/auth/permissions";
import { listAuditLogs } from "@/modules/admin/queries";
import { parseSearchParams, withParams } from "@/lib/search-params";
import { z } from "zod";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Pagination } from "@/components/novel/pagination";

export const metadata: Metadata = { title: "Audit log — Admin" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const querySchema = z.object({
  action: z.string().trim().max(64).optional(),
  targetType: z.string().trim().max(32).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

const QUICK_FILTERS = [
  { label: "All", action: null, targetType: null },
  { label: "User changes", action: "user.", targetType: null },
  { label: "Role changes", action: "role.", targetType: null },
  { label: "Moderation", action: "moderation.", targetType: null },
  { label: "Reports", action: "report.", targetType: null },
  { label: "Takedowns", action: "takedown.", targetType: null },
] as const;

/** Read-only audit trail: every privileged action, newest first. */
export default async function AdminAuditPage({ searchParams }: Props) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!userHasPermission(user, "audit:view")) redirect("/admin");

  const sp = await searchParams;
  const query = parseSearchParams(querySchema, sp) ?? querySchema.parse({});
  const log = await listAuditLogs(query);

  return (
    <div className="space-y-4">
      <header>
        <h2 className="font-display text-lg font-semibold text-foreground">Audit log</h2>
        <p className="text-sm text-[var(--muted-foreground)]">
          {log.meta.total} entr{log.meta.total === 1 ? "y" : "ies"} — append-only, written by every
          privileged action on the platform.
        </p>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        {QUICK_FILTERS.map((filter) => {
          const active = (query.action ?? null) === filter.action && (query.targetType ?? null) === filter.targetType;
          return (
            <Link
              key={filter.label}
              href={withParams(
                "/admin/audit",
                { action: filter.action, targetType: filter.targetType, page: null },
                sp,
              )}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                active
                  ? "bg-[var(--primary)]/15 text-[var(--primary)]"
                  : "text-[var(--muted-foreground)] hover:bg-[var(--surface)] hover:text-foreground"
              }`}
            >
              {filter.label}
            </Link>
          );
        })}
      </div>

      <form method="GET" className="flex flex-wrap items-center gap-2">
        <Input
          name="action"
          defaultValue={query.action ?? ""}
          placeholder="Action contains…"
          className="h-9 w-56 text-sm"
        />
        <Input
          name="targetType"
          defaultValue={query.targetType ?? ""}
          placeholder="Target type…"
          className="h-9 w-40 text-sm"
        />
        <Button type="submit" size="sm" variant="outline">
          Filter
        </Button>
        {(query.action || query.targetType) && (
          <Link href="/admin/audit" className="text-xs text-[var(--primary)] hover:underline">
            Clear
          </Link>
        )}
      </form>

      {log.items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-[var(--border)] p-6 text-sm text-[var(--muted-foreground)]">
          No audit entries match those filters.
        </p>
      ) : (
        <ul className="divide-y divide-[var(--border)] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
          {log.items.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">{entry.action}</Badge>
                  <Badge variant="muted">{entry.targetType}</Badge>
                  {entry.targetId ? (
                    <span className="font-mono text-[10px] text-[var(--muted-foreground)]">
                      {entry.targetId.slice(0, 8)}…
                    </span>
                  ) : null}
                </div>
                <p className="text-sm text-foreground">
                  <span className="font-medium">{entry.actor?.name ?? "System"}</span>
                  {entry.actor ? (
                    <span className="text-[var(--muted-foreground)]"> · {entry.actor.role}</span>
                  ) : null}
                </p>
                {entry.metadata && Object.keys(entry.metadata as object).length > 0 ? (
                  <p className="truncate font-mono text-[10px] text-[var(--muted-foreground)]">
                    {JSON.stringify(entry.metadata)}
                  </p>
                ) : null}
              </div>
              <div className="shrink-0 text-right">
                <p className="text-xs text-[var(--muted-foreground)]">
                  {new Date(entry.createdAt).toLocaleString()}
                </p>
                {entry.ip ? (
                  <p className="font-mono text-[10px] text-[var(--muted-foreground)]">{entry.ip}</p>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="flex justify-center">
        <Pagination meta={log.meta} params={sp} basePath="/admin/audit" />
      </div>

      <p className="flex items-center justify-center gap-1 text-xs text-[var(--muted-foreground)]">
        <History className="h-3.5 w-3.5" aria-hidden />
        Moderation actions also appear on the{" "}
        <Link href="/moderation" className="text-[var(--primary)] hover:underline">
          moderation dashboard
        </Link>
        .
      </p>
    </div>
  );
}
