import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getCurrentUser } from "@/modules/auth/session";
import { getGenreBySlug, listGenres, listNovels } from "@/modules/novels/queries";
import { novelListQuerySchema } from "@/modules/novels/schema";
import { parseSearchParams } from "@/lib/search-params";
import { NovelGrid } from "@/components/novel/novel-grid";
import { CatalogFilters } from "@/components/novel/catalog-filters";
import { Pagination } from "@/components/novel/pagination";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Compass } from "lucide-react";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const genre = await getGenreBySlug(slug);
  if (!genre) return { title: "Genre not found" };
  return { title: `${genre.name} novels`, description: genre.description ?? undefined };
}

export default async function GenreDetailPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const sp = await searchParams;

  const genre = await getGenreBySlug(slug);
  if (!genre) notFound();

  const user = await getCurrentUser();
  const query = parseSearchParams(novelListQuerySchema, sp) ?? novelListQuerySchema.parse({});

  const [result, allGenres] = await Promise.all([
    listNovels(
      { ...query, genre: slug, includeUnpublished: false },
      { viewerId: user?.id, viewerRole: user?.role },
    ),
    listGenres(true),
  ]);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <header className="mb-6">
        <div className="flex items-center gap-2 text-xs text-[var(--muted-foreground)]">
          <Link href="/genres" className="hover:text-[var(--primary)]">
            Genres
          </Link>
          <span>/</span>
          <span className="text-foreground">{genre.name}</span>
        </div>
        <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight text-foreground">
          {genre.name}
        </h1>
        {genre.description ? (
          <p className="mt-1 max-w-3xl text-sm text-[var(--muted-foreground)]">{genre.description}</p>
        ) : null}
        <div className="mt-3 flex flex-wrap gap-2">
          {allGenres
            .filter((item) => item.slug !== genre.slug)
            .slice(0, 10)
            .map((item) => (
              <Link key={item.slug} href={`/genres/${item.slug}`}>
                <Badge variant="muted" className="hover:border-[var(--primary)] hover:text-[var(--primary)]">
                  {item.name}
                </Badge>
              </Link>
            ))}
        </div>
      </header>

      <div className="grid gap-8 lg:grid-cols-[260px_1fr]">
        <aside className="h-fit rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4 lg:sticky lg:top-24">
          <h2 className="mb-3 font-display text-sm font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
            Refine
          </h2>
          <CatalogFilters params={{ ...sp, genre: slug }} action={`/genres/${slug}`} />
        </aside>

        <section aria-label={`${genre.name} novels`}>
          <p className="mb-4 text-sm text-[var(--muted-foreground)]">
            {result.meta.total} {result.meta.total === 1 ? "novel" : "novels"}
          </p>
          {result.items.length > 0 ? (
            <>
              <NovelGrid novels={result.items} className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-4" />
              <Pagination meta={result.meta} params={sp} basePath={`/genres/${genre.slug}`} />
            </>
          ) : (
            <EmptyState
              icon={Compass}
              title="No novels in this genre yet"
              description="Once stories are tagged with this genre they will show up here."
              action={
                <Button asChild variant="outline">
                  <Link href="/explore">Browse everything</Link>
                </Button>
              }
            />
          )}
        </section>
      </div>
    </div>
  );
}
