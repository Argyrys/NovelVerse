import type { Metadata } from "next";
import Link from "next/link";
import { listGenres } from "@/modules/novels/queries";
import { GenreTiles } from "@/components/novel/genre-chips";
import { EmptyState } from "@/components/ui/empty-state";

export const metadata: Metadata = {
  title: "Genres",
  description: "Browse every genre on NovelVerse, from fantasy and romance to sci-fi and cultivation.",
};

export default async function GenresPage() {
  const genres = await listGenres(true);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <header className="mb-6">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-foreground">Genres</h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          {genres.length} genres · pick one to filter the catalog.
        </p>
      </header>

      {genres.length > 0 ? (
        <GenreTiles genres={genres} />
      ) : (
        <EmptyState
          title="No genres defined"
          description="Genres are seeded with the database. Run `pnpm db:seed` to load them."
          action={
            <Link href="/explore" className="text-sm text-[var(--primary)] hover:underline">
              Browse everything instead
            </Link>
          }
        />
      )}
    </div>
  );
}
