import Link from "next/link";
import { getCurrentUser } from "@/modules/auth/session";
import { getHomeSections } from "@/modules/novels/queries";
import { getReadingEntryPoint } from "@/modules/chapters/queries";
import { FeaturedHero } from "@/components/novel/featured-hero";
import { NovelSection } from "@/components/novel/novel-section";
import { NovelGrid } from "@/components/novel/novel-grid";
import { GenreTiles } from "@/components/novel/genre-chips";
import { AuthorGrid } from "@/components/novel/author-grid";
import { RecentlyReadRow } from "@/components/novel/recently-read-row";
import { SectionHeader } from "@/components/novel/section-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Button } from "@/components/ui/button";

export const metadata = {
  title: "NovelVerse — Read. Discover. Create.",
  description:
    "Discover original novels, authorized imports and translations. Track your reading, join the discussion and publish your own stories.",
};

export default async function HomePage() {
  const user = await getCurrentUser();
  const sections = await getHomeSections(user?.id);

  const entryPoint =
    sections.featured && user ? await getReadingEntryPoint(sections.featured.id, user.id) : null;

  const hasAnyNovel =
    sections.trending.length > 0 ||
    sections.popular.length > 0 ||
    sections.recentlyUpdated.length > 0;

  return (
    <div className="mx-auto max-w-7xl px-4 pb-8 pt-6 sm:px-6">
      {!hasAnyNovel ? (
        <div className="py-10">
          <EmptyState
            title="The catalog is empty"
            description="No novels have been published yet. Start the development database with `pnpm db:seed` to load sample original novels, or sign up as an author to publish the first story."
            action={
              <>
                <Button asChild>
                  <Link href="/register">Create an account</Link>
                </Button>
                <Button asChild variant="outline">
                  <Link href="/explore">Browse the catalog</Link>
                </Button>
              </>
            }
          />
        </div>
      ) : (
        <>
          {sections.featured ? (
            <div className="mb-12">
              <FeaturedHero
                novel={sections.featured}
                startHref={entryPoint ? `/read/${entryPoint.id}` : null}
              />
            </div>
          ) : null}

          {user && sections.recentlyRead.length > 0 ? (
            <section className="mb-12">
              <SectionHeader
                title="Continue reading"
                description="Pick up exactly where you stopped."
              />
              <RecentlyReadRow entries={sections.recentlyRead} />
            </section>
          ) : null}

          <NovelSection
            title="Trending now"
            description="What the community is reading this week."
            href="/rankings?sort=TRENDING"
            novels={sections.trending}
          />

          <NovelSection
            title="Most popular"
            description="The most-read novels on NovelVerse."
            href="/rankings?sort=POPULAR"
            novels={sections.popular}
          />

          <NovelSection
            title="Recently updated"
            description="Fresh chapters, just released."
            href="/explore?sort=LATEST"
            novels={sections.recentlyUpdated}
          />

          <section className="mb-12">
            <SectionHeader
              title="New original novels"
              description="Stories written and published on NovelVerse."
              href="/explore?origin=ORIGINAL&sort=NEWEST"
            />
            {sections.newOriginals.length > 0 ? (
              <NovelGrid novels={sections.newOriginals} />
            ) : (
              <EmptyState
                title="No original novels yet"
                description="Original works appear here as soon as authors publish them."
              />
            )}
          </section>

          <NovelSection
            title="Recommended for you"
            description={
              user ? "Based on what you read and bookmarked." : "Popular picks to get you started."
            }
            href="/explore?sort=RATING"
            novels={sections.recommended}
          />

          <NovelSection
            title="Recently completed"
            description="Binge-ready stories with full endings."
            href="/explore?status=COMPLETED"
            novels={sections.recentlyCompleted}
          />

          <section className="mb-12">
            <SectionHeader
              title="Popular genres"
              description="Find your next obsession by genre."
              href="/genres"
            />
            <GenreTiles genres={sections.genres.slice(0, 12)} />
          </section>

          <section className="mb-4">
            <SectionHeader title="Popular authors" description="Writers worth following." />
            {sections.popularAuthors.length > 0 ? (
              <AuthorGrid authors={sections.popularAuthors} />
            ) : (
              <EmptyState
                title="No authors yet"
                description="Author profiles appear here once writers join the platform."
              />
            )}
          </section>
        </>
      )}
    </div>
  );
}
