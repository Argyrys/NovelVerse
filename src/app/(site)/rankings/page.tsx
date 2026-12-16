import type { Metadata } from "next";
import Link from "next/link";
import { getCurrentUser } from "@/modules/auth/session";
import { listGenres, listNovels, NOVEL_SORTS } from "@/modules/novels/queries";
import { novelListQuerySchema } from "@/modules/novels/schema";
import { parseSearchParams, withParams } from "@/lib/search-params";
import { NovelGrid } from "@/components/novel/novel-grid";
import { GenreFilterChips } from "@/components/novel/genre-filter-chips";
import { Pagination } from "@/components/novel/pagination";
import { EmptyState } from "@/components/ui/empty-state";
import { cn } from "@/lib/cn";
import { Trophy } from "lucide-react";

export const metadata: Metadata = {
  title: "Rankings",
  description: "The most trending, popular and highest-rated novels on NovelVerse.",
};

const TABS: Array<{ sort: (typeof NOVEL_SORTS)[number]; label: string }> = [
  { sort: "TRENDING", label: "Trending" },
  { sort: "POPULAR", label: "Most read" },
  { sort: "RATING", label: "Top rated" },
  { sort: "LATEST", label: "Recently updated" },
  { sort: "NEWEST", label: "New releases" },
  { sort: "WORDS", label: "Longest" },
];

type Props = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function RankingsPage({ searchParams }: Props) {
  const params = await searchParams;
  const user = await getCurrentUser();

  const parsed = parseSearchParams(novelListQuerySchema, params);
  const sort = (parsed?.sort ?? "TRENDING") as (typeof NOVEL_SORTS)[number];

  const [result, genres] = await Promise.all([
    listNovels(
      { ...(parsed ?? novelListQuerySchema.parse({})), sort, includeUnpublished: false },
      { viewerId: user?.id, viewerRole: user?.role },
    ),
    listGenres(),
  ]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <header className="mb-6">
        <h1 className="flex items-center gap-2 font-display text-3xl font-semibold tracking-tight text-foreground">
          <Trophy className="h-7 w-7 text-[var(--secondary)]" aria-hidden /> Rankings
        </h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          Updated continuously from reading activity, ratings and release velocity.
        </p>
      </header>

      <div className="mb-6 flex flex-wrap gap-2" role="tablist" aria-label="Ranking categories">
        {TABS.map((tab) => (
          <Link
            key={tab.sort}
            href={withParams("/rankings", { sort: tab.sort, page: 1 }, params)}
            role="tab"
            aria-selected={tab.sort === sort}
            className={cn(
              "rounded-md border px-4 py-2 text-sm font-medium transition-colors",
              tab.sort === sort
                ? "border-[var(--primary)] bg-[color-mix(in_srgb,var(--primary)_16%,transparent)] text-[var(--primary)]"
                : "border-[var(--border)] text-[var(--muted-foreground)] hover:border-[var(--primary)] hover:text-foreground",
            )}
          >
            {tab.label}
          </Link>
        ))}
      </div>

      <GenreFilterChips
        genres={genres}
        counts={Object.fromEntries(genres.map((genre) => [genre.slug, genre.novelCount]))}
        params={params}
        basePath="/rankings"
        allLabel="All genres"
        className="mb-6"
      />

      {result.items.length > 0 ? (
        <>
          <NovelGrid novels={result.items} className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-4" />
          <Pagination meta={result.meta} params={params} basePath="/rankings" />
        </>
      ) : (
        <EmptyState
          title="No ranked novels yet"
          description="Rankings appear as soon as novels receive reads and ratings."
        />
      )}
    </div>
  );
}
