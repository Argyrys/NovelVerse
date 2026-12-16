import type { Metadata } from "next";
import { getCurrentUser } from "@/modules/auth/session";
import { catalogQuery } from "@/integrations/search";
import { novelListQuerySchema } from "@/modules/novels/schema";
import { parseSearchParams } from "@/lib/search-params";
import { NovelGrid } from "@/components/novel/novel-grid";
import { CatalogFilters } from "@/components/novel/catalog-filters";
import { Pagination } from "@/components/novel/pagination";
import { EmptyState } from "@/components/ui/empty-state";
import { firstParam } from "@/lib/search-params";
import { Compass } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";

export const metadata: Metadata = {
  title: "Explore",
  description: "Browse and filter the full NovelVerse catalog by genre, status, origin and more.",
};

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function ExplorePage({ searchParams }: Props) {
  const params = await searchParams;
  const user = await getCurrentUser();

  const query =
    parseSearchParams(novelListQuerySchema, params) ?? novelListQuerySchema.parse({});

  const result = await catalogQuery(
    {
      ...query,
      includeUnpublished: false,
    },
    { viewerId: user?.id, viewerRole: user?.role },
  );

  const activeGenre = firstParam(params.genre);
  const heading = query.q
    ? `Results for “${query.q}”`
    : activeGenre
      ? `Genre: ${activeGenre.replace(/-/g, " ")}`
      : "Explore novels";

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <header className="mb-6">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-foreground">{heading}</h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          {result.meta.total} {result.meta.total === 1 ? "novel" : "novels"} · page {result.meta.page} of{" "}
          {result.meta.totalPages}
        </p>
      </header>

      <div className="grid gap-8 lg:grid-cols-[260px_1fr]">
        <aside className="h-fit rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 lg:sticky lg:top-24">
          <h2 className="mb-3 font-display text-sm font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            Filters
          </h2>
          <CatalogFilters params={params} />
        </aside>

        <section aria-label="Catalog results">
          {result.items.length > 0 ? (
            <>
              <NovelGrid novels={result.items} className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-4" />
              <Pagination meta={result.meta} params={params} basePath="/explore" />
            </>
          ) : (
            <EmptyState
              icon={Compass}
              title="No novels match these filters"
              description="Try clearing a filter or searching for something else."
              action={
                <Button asChild variant="outline">
                  <Link href="/explore">Clear filters</Link>
                </Button>
              }
            />
          )}
        </section>
      </div>
    </div>
  );
}
