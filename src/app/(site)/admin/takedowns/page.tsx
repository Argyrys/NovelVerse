import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { Scale } from "lucide-react";
import { getCurrentUser } from "@/modules/auth/session";
import { userHasPermission } from "@/modules/auth/permissions";
import { listTakedowns } from "@/modules/admin/queries";
import { parseSearchParams, withParams } from "@/lib/search-params";
import { z } from "zod";
import { Pagination } from "@/components/novel/pagination";
import { TakedownQueue } from "@/components/admin/takedown-queue";

export const metadata: Metadata = { title: "Takedowns — Admin" };

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

const querySchema = z.object({
  status: z.enum(["RECEIVED", "UNDER_REVIEW", "ACTIONED", "REJECTED", "WITHDRAWN"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

const FILTERS = [
  { key: undefined, label: "All" },
  { key: "RECEIVED", label: "Received" },
  { key: "UNDER_REVIEW", label: "Under review" },
  { key: "ACTIONED", label: "Actioned" },
  { key: "REJECTED", label: "Rejected" },
] as const;

export default async function AdminTakedownsPage({ searchParams }: Props) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!userHasPermission(user, "takedown:handle")) redirect("/admin");

  const sp = await searchParams;
  const query = parseSearchParams(querySchema, sp) ?? querySchema.parse({});
  const queue = await listTakedowns(query);

  return (
    <div className="space-y-4">
      <header>
        <h2 className="font-display text-lg font-semibold text-foreground">Copyright takedowns</h2>
        <p className="text-sm text-[var(--muted-foreground)]">
          Requests filed via the public{" "}
          <Link href="/takedown" className="text-[var(--primary)] hover:underline">
            takedown form
          </Link>
          . Nothing is removed automatically — decide with a note; every decision is audited.
        </p>
      </header>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {FILTERS.slice(1).map((filter) => (
          <div key={filter.key} className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
            <p className="text-xl font-semibold text-foreground">{queue.stats[filter.key as keyof typeof queue.stats]}</p>
            <p className="text-xs uppercase tracking-wider text-[var(--muted-foreground)]">{filter.label}</p>
          </div>
        ))}
        <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-3">
          <p className="text-xl font-semibold text-[var(--muted-foreground)]">{queue.stats.WITHDRAWN}</p>
          <p className="text-xs uppercase tracking-wider text-[var(--muted-foreground)]">Withdrawn</p>
        </div>
      </div>

      <nav className="flex flex-wrap gap-1" aria-label="Filter takedowns">
        {FILTERS.map((filter) => (
          <Link
            key={filter.label}
            href={withParams("/admin/takedowns", { status: filter.key ?? null, page: null }, sp)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              (query.status ?? undefined) === filter.key
                ? "bg-[var(--primary)]/15 text-[var(--primary)]"
                : "text-[var(--muted-foreground)] hover:bg-[var(--surface)] hover:text-foreground"
            }`}
          >
            {filter.label}
          </Link>
        ))}
      </nav>

      <TakedownQueue requests={queue.items} />

      <div className="flex justify-center">
        <Pagination meta={queue.meta} params={sp} basePath="/admin/takedowns" />
      </div>

      <p className="flex items-center justify-center gap-1 text-xs text-[var(--muted-foreground)]">
        <Scale className="h-3.5 w-3.5" aria-hidden />
        External-reference novels store metadata + source link only — they are never republished here.
      </p>
    </div>
  );
}
