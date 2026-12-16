import Link from "next/link";
import { firstParam, withParams } from "@/lib/search-params";
import { formatCompactNumber } from "@/lib/format";
import { cn } from "@/lib/cn";

type GenreLike = { name: string; slug: string; color: string | null };

/**
 * Genre filter chips that rewrite the current page's `genre` param.
 *
 * - `counts` (optional): per-slug counts — Meilisearch facet distribution on
 *   the search page, catalog-wide genre counts on rankings. When provided,
 *   genres with zero matches are hidden.
 * - Clicking the active chip clears the filter.
 */
export function GenreFilterChips({
  genres,
  counts,
  params,
  basePath,
  allLabel = "All genres",
  className,
}: {
  genres: GenreLike[];
  counts?: Record<string, number>;
  params: Record<string, string | string[] | undefined>;
  basePath: string;
  allLabel?: string;
  className?: string;
}) {
  const activeSlug = firstParam(params.genre);

  const items = genres
    .filter((genre) => (counts ? (counts[genre.slug] ?? 0) > 0 : true))
    .map((genre) => ({ ...genre, count: counts ? counts[genre.slug] : undefined }))
    .sort((a, b) => (b.count ?? 0) - (a.count ?? 0));

  if (items.length === 0) return null;

  const chipClass = (active: boolean) =>
    cn(
      "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors",
      active
        ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_16%,transparent)] text-[var(--primary)]"
        : "border-[var(--border)] bg-[var(--surface)] text-[var(--muted-foreground)] hover:border-[var(--primary)] hover:text-foreground",
    );

  return (
    <div className={cn("flex flex-wrap gap-2", className)} role="group" aria-label="Filter by genre">
      <Link
        href={withParams(basePath, { genre: null, page: 1 }, params)}
        aria-current={activeSlug ? undefined : "true"}
        className={chipClass(!activeSlug)}
      >
        {allLabel}
      </Link>
      {items.map((genre) => {
        const active = genre.slug === activeSlug;
        return (
          <Link
            key={genre.slug}
            href={withParams(basePath, { genre: active ? null : genre.slug, page: 1 }, params)}
            aria-current={active ? "true" : undefined}
            className={chipClass(active)}
          >
            <span
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: genre.color ?? "var(--primary)" }}
              aria-hidden
            />
            {genre.name}
            {genre.count !== undefined ? (
              <span className="text-xs text-[var(--muted-foreground)]">{formatCompactNumber(genre.count)}</span>
            ) : null}
          </Link>
        );
      })}
    </div>
  );
}
