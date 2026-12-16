import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { getCurrentUser } from "@/modules/auth/session";
import { userHasPermission } from "@/modules/auth/permissions";
import { getAdminOverview, listAuditLogs } from "@/modules/admin/queries";

export const dynamic = "force-dynamic";

type Stat = { label: string; value: number | string; accent?: string };

function StatCard({ stat }: { stat: Stat }) {
  return (
    <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
      <p className={`text-2xl font-semibold ${stat.accent ?? "text-foreground"}`}>{stat.value}</p>
      <p className="mt-0.5 text-xs uppercase tracking-wider text-[var(--muted-foreground)]">{stat.label}</p>
    </div>
  );
}

/** Overview: platform health at a glance + shortcuts to the admin sections. */
export default async function AdminOverviewPage() {
  const user = await getCurrentUser();
  const [overview, audit] = await Promise.all([
    getAdminOverview(),
    userHasPermission(user, "audit:view")
      ? listAuditLogs({ page: 1, pageSize: 6 })
      : Promise.resolve(null),
  ]);

  const canManageUsers = userHasPermission(user, "user:manage");
  const canHandleTakedowns = userHasPermission(user, "takedown:handle");

  return (
    <div className="space-y-8">
      <section>
        <h2 className="font-display text-lg font-semibold text-foreground">Accounts</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard stat={{ label: "Total users", value: overview.users.total }} />
          <StatCard stat={{ label: "Active", value: overview.users.active, accent: "text-emerald-400" }} />
          <StatCard
            stat={{ label: "Suspended", value: overview.users.suspended, accent: "text-rose-400" }}
          />
          <StatCard
            stat={{
              label: "Admins / Moderators",
              value: `${overview.users.byRole.ADMIN ?? 0} / ${overview.users.byRole.MODERATOR ?? 0}`,
              accent: "text-[var(--primary)]",
            }}
          />
        </div>
      </section>

      <section>
        <h2 className="font-display text-lg font-semibold text-foreground">Content</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard stat={{ label: "Novels", value: overview.content.novels }} />
          <StatCard stat={{ label: "Chapters", value: overview.content.chapters }} />
          <StatCard stat={{ label: "Reviews", value: overview.content.reviews }} />
          <StatCard stat={{ label: "Comments", value: overview.content.comments }} />
        </div>
      </section>

      <section>
        <h2 className="font-display text-lg font-semibold text-foreground">Moderation & rights</h2>
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatCard
            stat={{
              label: "Open reports",
              value: overview.moderation.openReports,
              accent: "text-[var(--secondary)]",
            }}
          />
          <StatCard
            stat={{ label: "In review", value: overview.moderation.reviewingReports, accent: "text-[var(--primary)]" }}
          />
          <StatCard
            stat={{ label: "Hidden content", value: overview.moderation.hiddenContent, accent: "text-rose-400" }}
          />
          <StatCard
            stat={{
              label: "Pending takedowns",
              value: overview.takedowns.pending,
              accent: overview.takedowns.pending > 0 ? "text-[var(--secondary)]" : undefined,
            }}
          />
        </div>
        <p className="mt-3 text-xs text-[var(--muted-foreground)]">
          {overview.moderation.actions7d} moderation action(s) in the last 7 days ·{" "}
          {overview.takedowns.total} takedown request(s) ever filed.
        </p>
      </section>

      <section className="grid gap-3 sm:grid-cols-2">
        {canManageUsers ? (
          <Link
            href="/admin/users"
            className="group flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 transition-colors hover:border-[var(--primary)]"
          >
            <span className="text-sm font-medium text-foreground">Manage accounts & roles</span>
            <ArrowRight className="h-4 w-4 text-[var(--muted-foreground)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--primary)]" aria-hidden />
          </Link>
        ) : null}
        {canHandleTakedowns ? (
          <Link
            href="/admin/takedowns"
            className="group flex items-center justify-between rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 transition-colors hover:border-[var(--primary)]"
          >
            <span className="text-sm font-medium text-foreground">
              Takedown queue{overview.takedowns.pending > 0 ? ` (${overview.takedowns.pending} pending)` : ""}
            </span>
            <ArrowRight className="h-4 w-4 text-[var(--muted-foreground)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--primary)]" aria-hidden />
          </Link>
        ) : null}
      </section>

      {audit ? (
        <section>
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-semibold text-foreground">Recent activity</h2>
            <Link href="/admin/audit" className="text-xs text-[var(--primary)] hover:underline">
              Full audit log
            </Link>
          </div>
          {audit.items.length === 0 ? (
            <p className="mt-3 rounded-lg border border-dashed border-[var(--border)] p-4 text-sm text-[var(--muted-foreground)]">
              Nothing recorded yet.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-[var(--border)] overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--surface)]">
              {audit.items.map((entry) => (
                <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm text-foreground">
                      <span className="font-medium">{entry.actor?.name ?? "System"}</span>{" "}
                      <span className="text-[var(--muted-foreground)]">{entry.action}</span>{" "}
                      <span className="text-[var(--muted-foreground)]">on {entry.targetType.toLowerCase()}</span>
                    </p>
                  </div>
                  <span className="shrink-0 text-xs text-[var(--muted-foreground)]">
                    {new Date(entry.createdAt).toLocaleString()}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}
    </div>
  );
}
