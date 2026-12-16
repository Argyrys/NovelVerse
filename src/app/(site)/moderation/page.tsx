import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";
import { getCurrentUser } from "@/modules/auth/session";
import { userHasPermission } from "@/modules/auth/permissions";
import { canHandleReports, canModerate } from "@/modules/community/permissions";
import { reportListQuerySchema } from "@/modules/moderation/schema";
import { listModerationActions, listReports } from "@/modules/moderation/queries";
import { parseSearchParams, withParams } from "@/lib/search-params";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Pagination } from "@/components/novel/pagination";
import { ReportQueue } from "@/components/moderation/report-queue";

export const metadata: Metadata = {
  title: "Moderation",
  description: "Review user reports and take moderation action.",
};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const STATUSES = [
  { key: undefined, label: "All" },
  { key: "OPEN", label: "Open" },
  { key: "REVIEWING", label: "Reviewing" },
  { key: "RESOLVED", label: "Resolved" },
  { key: "DISMISSED", label: "Dismissed" },
] as const;

const ACTION_PHRASE: Record<string, string> = {
  HIDE: "hid",
  DELETE: "removed",
  RESTORE: "restored",
  WARN: "warned",
};

export default async function ModerationPage({ searchParams }: Props) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const mayModerate = canModerate(user) || canHandleReports(user);
  const sp = await searchParams;

  if (!mayModerate) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 sm:px-6">
        <EmptyState
          icon={ShieldCheck}
          title="Moderators only"
          description="The moderation queue is available to moderator and admin accounts."
        />
        <div className="mt-4 text-center">
          <Link href="/" className="text-sm text-[var(--primary)] hover:underline">
            Back home
          </Link>
        </div>
      </div>
    );
  }

  const query = parseSearchParams(reportListQuerySchema, sp) ?? reportListQuerySchema.parse({});
  const [queue, actions] = await Promise.all([
    listReports(query),
    listModerationActions({ page: 1, pageSize: 8 }),
  ]);

  const stats = queue.stats;

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
      <header className="mb-6">
        <h1 className="flex items-center gap-2 font-display text-3xl font-semibold tracking-tight text-foreground">
          <ShieldCheck className="h-7 w-7 text-[var(--primary)]" aria-hidden /> Moderation
        </h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          Work the report queue, hide or restore content, and warn users. Every action is audited.
        </p>
      </header>

      {/* Stats */}
      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          { label: "Open", value: stats.open, accent: "text-[var(--secondary)]" },
          { label: "Reviewing", value: stats.reviewing, accent: "text-[var(--primary)]" },
          { label: "Resolved", value: stats.resolved, accent: "text-emerald-400" },
          { label: "Dismissed", value: stats.dismissed, accent: "text-[var(--muted-foreground)]" },
          { label: "Hidden content", value: stats.hiddenContent, accent: "text-rose-400" },
        ].map((stat) => (
          <div key={stat.label} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
            <p className={`text-xl font-semibold ${stat.accent}`}>{stat.value}</p>
            <p className="text-xs uppercase tracking-wider text-[var(--muted-foreground)]">{stat.label}</p>
          </div>
        ))}
      </div>

      {/* Status filter */}
      <nav className="mb-4 flex flex-wrap gap-1" aria-label="Filter reports">
        {STATUSES.map((status) => {
          const active = (query.status ?? undefined) === status.key;
          return (
            <Link
              key={status.label}
              href={withParams("/moderation", { status: status.key ?? null, page: null }, sp)}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                active
                  ? "bg-[var(--primary)]/15 text-[var(--primary)]"
                  : "text-[var(--muted-foreground)] hover:bg-[var(--surface)] hover:text-foreground"
              }`}
            >
              {status.label}
            </Link>
          );
        })}
      </nav>

      <ReportQueue reports={queue.items} />

      <div className="mt-4">
        <Pagination meta={queue.meta} params={sp} basePath="/moderation" />
      </div>

      {/* Recent audit trail */}
      <section className="mt-10">
        <h2 className="font-display text-lg font-semibold text-foreground">Recent moderator actions</h2>
        {actions.items.length === 0 ? (
          <p className="mt-3 rounded-lg border border-dashed border-[var(--border)] p-4 text-sm text-[var(--muted-foreground)]">
            No moderation actions recorded yet.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {actions.items.map((action) => (
              <li
                key={action.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="truncate text-sm text-foreground">
                    <span className="font-medium">{action.moderator.name}</span>{" "}
                    <span className="text-[var(--muted-foreground)]">
                      {ACTION_PHRASE[action.action] ?? action.action.toLowerCase()}
                    </span>{" "}
                    a {action.targetType.toLowerCase()}
                    {action.target ? ` — ${action.target.label}` : ""}
                  </p>
                  {action.reason ? (
                    <p className="truncate text-xs text-[var(--muted-foreground)]">Reason: {action.reason}</p>
                  ) : null}
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Badge variant="outline">{action.action}</Badge>
                  <span className="text-xs text-[var(--muted-foreground)]">
                    {new Date(action.createdAt).toLocaleString()}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        )}
        {userHasPermission(user, "audit:view") && actions.meta.totalPages > 1 ? (
          <p className="mt-3 text-center text-xs text-[var(--muted-foreground)]">
            Full audit log arrives with the admin phase.
          </p>
        ) : null}
      </section>
    </div>
  );
}
