import Link from "next/link";
import { ChevronLeft, ChevronRight } from "lucide-react";
import type { PaginationMeta } from "@/server/api/http";
import { withParams } from "@/lib/search-params";
import { cn } from "@/lib/cn";

/** Link-based pagination that preserves all current filters. */
export function Pagination({
  meta,
  params,
  basePath,
}: {
  meta: PaginationMeta;
  params: Record<string, string | string[] | undefined>;
  basePath: string;
}) {
  if (meta.totalPages <= 1) return null;

  const pages: number[] = [];
  const start = Math.max(1, meta.page - 2);
  const end = Math.min(meta.totalPages, meta.page + 2);
  for (let page = start; page <= end; page++) pages.push(page);

  return (
    <nav className="mt-10 flex items-center justify-center gap-2" aria-label="Pagination">
      {meta.hasPrev ? (
        <Link
          href={withParams(basePath, { page: meta.page - 1 }, params)}
          className="inline-flex h-10 items-center gap-1 rounded-md border border-[var(--border)] px-3 text-sm text-[var(--muted-foreground)] transition-colors hover:border-[var(--primary)] hover:text-foreground"
        >
          <ChevronLeft className="h-4 w-4" aria-hidden /> Prev
        </Link>
      ) : (
        <span className="inline-flex h-10 items-center gap-1 rounded-md border border-[var(--border)] px-3 text-sm text-[var(--muted-foreground)] opacity-40">
          <ChevronLeft className="h-4 w-4" aria-hidden /> Prev
        </span>
      )}

      {pages.map((page) => (
        <Link
          key={page}
          href={withParams(basePath, { page }, params)}
          aria-current={page === meta.page ? "page" : undefined}
          className={cn(
            "inline-flex h-10 w-10 items-center justify-center rounded-md border text-sm transition-colors",
            page === meta.page
              ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_16%,transparent)] text-[var(--primary)]"
              : "border-[var(--border)] text-[var(--muted-foreground)] hover:border-[var(--primary)] hover:text-foreground",
          )}
        >
          {page}
        </Link>
      ))}

      {meta.hasNext ? (
        <Link
          href={withParams(basePath, { page: meta.page + 1 }, params)}
          className="inline-flex h-10 items-center gap-1 rounded-md border border-[var(--border)] px-3 text-sm text-[var(--muted-foreground)] transition-colors hover:border-[var(--primary)] hover:text-foreground"
        >
          Next <ChevronRight className="h-4 w-4" aria-hidden />
        </Link>
      ) : (
        <span className="inline-flex h-10 items-center gap-1 rounded-md border border-[var(--border)] px-3 text-sm text-[var(--muted-foreground)] opacity-40">
          Next <ChevronRight className="h-4 w-4" aria-hidden />
        </span>
      )}
    </nav>
  );
}
