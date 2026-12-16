import type { Metadata } from "next";
import Link from "next/link";
import { Search as SearchIcon } from "lucide-react";
import { getCurrentUser } from "@/modules/auth/session";
import { catalogQuery } from "@/integrations/search";
import { listGenres } from "@/modules/novels/queries";
import { novelListQuerySchema } from "@/modules/novels/schema";
import { firstParam, parseSearchParams } from "@/lib/search-params";
import { NovelGrid } from "@/components/novel/novel-grid";
import { Pagination } from "@/components/novel/pagination";
import { CatalogFilters } from "@/components/novel/catalog-filters";
import { GenreFilterChips } from "@/components/novel/genre-filter-chips";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Search",
  description: "Search novels by title, author, tag or synopsis.",
};

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function SearchPage({ searchParams }: Props) {
  const params = await searchParams;
  const user = await getCurrentUser();

  const q = firstParam(params.q)?.trim() ?? "";
  const parsed = parseSearchParams(novelListQuerySchema, params);
  const query = parsed ?? novelListQuerySchema.parse({});

  const result = q
    ? await catalogQuery(
        { ...query, q, includeUnpublished: false },
        { viewerId: user?.id, viewerRole: user?.role },
      )
    : null;

  const genres = result ? await listGenres() : [];

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <header className="mb-6 max-w-2xl">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-foreground">Search</h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          Find novels by title, author, tag or synopsis.
        </p>
        <form method="GET" action="/search" role="search" className="mt-4 flex gap-2">
          <label htmlFor="search-q" className="sr-only">
            Search novels
          </label>
          <input
            id="search-q"
            type="search"
            name="q"
            defaultValue={q}
            placeholder="e.g. ash crown, cultivation, Elara…"
            className="h-11 flex-1 rounded-md border border-[var(--border)] bg-[var(--surface)] px-4 text-sm text-foreground placeholder:text-[var(--muted-foreground)] focus:border-[var(--primary)] focus:outline-none"
          />
          <Button type="submit" size="lg">
            <SearchIcon className="h-4 w-4" aria-hidden /> Search
          </Button>
        </form>
      </header>

      {!q ? (
        <EmptyState
          icon={SearchIcon}
          title="Start typing to search"
          description="Try a title, an author name, or a genre tag like “cultivation”."
        />
      ) : result && result.items.length > 0 ? (
        <div className="grid gap-8 lg:grid-cols-[260px_1fr]">
          <aside className="h-fit rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 lg:sticky lg:top-24">
            <h2 className="mb-3 font-display text-sm font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
              Refine
            </h2>
            <CatalogFilters params={params} action="/search" hideQuery />
          </aside>

          <section aria-label="Search results">
            <p className="mb-4 text-sm text-[var(--muted-foreground)]">
              {result.meta.total} {result.meta.total === 1 ? "result" : "results"} for “{q}”
            </p>

            <GenreFilterChips
              genres={genres}
              counts={result.facets?.genreSlugs}
              params={params}
              basePath="/search"
              className="mb-5"
            />

            <NovelGrid novels={result.items} className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-4" />
            <Pagination meta={result.meta} params={params} basePath="/search" />
          </section>
        </div>
      ) : (
        <EmptyState
          icon={SearchIcon}
          title={`No matches for “${q}”`}
          description="Check the spelling, try fewer words, or browse the catalog by genre."
          action={
            <Button asChild variant="outline">
              <Link href="/explore">Browse all novels</Link>
            </Button>
          }
        />
      )}
    </div>
  );
}
