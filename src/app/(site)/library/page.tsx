import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/modules/auth/session";
import { getLibraryData } from "@/modules/library/queries";
import { NovelGrid } from "@/components/novel/novel-grid";
import { RecentlyReadRow } from "@/components/novel/recently-read-row";
import { SectionHeader } from "@/components/novel/section-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Library",
  description: "Your bookmarked novels and where you left off reading.",
};

export default async function LibraryPage() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");

  const data = await getLibraryData(user.id);

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <header className="mb-6">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-foreground">Library</h1>
        <p className="mt-1 text-sm text-[var(--muted-foreground)]">
          Bookmarked novels and your reading progress.
        </p>
      </header>

      {data.bookmarks.length === 0 && data.reading.length === 0 ? (
        <EmptyState
          title="Nothing here yet"
          description="Bookmark novels to see them here, and progress appears once you start reading."
          action={
            <Button asChild>
              <Link href="/explore">Browse the catalog</Link>
            </Button>
          }
        />
      ) : (
        <>
          {data.bookmarks.length > 0 && (
            <section className="mb-12">
              <SectionHeader
                title="Bookmarked"
                description="Novels you saved with the bookmark button."
              />
              <NovelGrid novels={data.bookmarks} />
            </section>
          )}

          {data.reading.length > 0 && (
            <section className="mb-12">
              <SectionHeader
                title="Continue reading"
                description="Pick up exactly where you stopped."
              />
              <RecentlyReadRow entries={data.reading} />
            </section>
          )}
        </>
      )}
    </div>
  );
}
