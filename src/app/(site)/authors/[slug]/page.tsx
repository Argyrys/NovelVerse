import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { BadgeCheck, CalendarDays, Globe, Library, Users } from "lucide-react";
import { getAuthorBySlug, getAuthorNovels } from "@/modules/novels/queries";
import { formatDate, formatCompactNumber } from "@/lib/format";
import { NovelGrid } from "@/components/novel/novel-grid";
import { Pagination } from "@/components/novel/pagination";
import { SectionHeader } from "@/components/novel/section-header";
import { EmptyState } from "@/components/ui/empty-state";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const author = await getAuthorBySlug(slug);
  if (!author) return { title: "Author not found" };
  return { title: `${author.penName} — Novels`, description: author.bio ?? undefined };
}

export default async function AuthorPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const sp = await searchParams;

  const author = await getAuthorBySlug(slug);
  if (!author) notFound();

  const page = Number(sp.page) > 0 ? Number(sp.page) : 1;
  const novels = await getAuthorNovels(author.id, { page, pageSize: 24 });

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--surface)]">
        <div className="h-32 w-full bg-[var(--surface-elevated)] sm:h-40">
          {author.bannerUrl && (
            <Image src={author.bannerUrl} alt="" width={1200} height={400} className="h-full w-full object-cover" />
          )}
        </div>
        <div className="flex flex-col gap-5 p-6 sm:flex-row sm:items-end sm:-mt-12">
          <Avatar className="h-24 w-24 border-4 border-[var(--surface)] shadow-xl shadow-black/40">
            {author.avatarUrl ? <AvatarImage src={author.avatarUrl} alt="" /> : null}
            <AvatarFallback className="text-xl">{author.penName.slice(0, 2).toUpperCase()}</AvatarFallback>
          </Avatar>
          <div className="min-w-0 flex-1 sm:pt-12">
            <h1 className="flex items-center gap-2 font-display text-3xl font-semibold tracking-tight text-foreground">
              {author.penName}
              {author.verified && <BadgeCheck className="h-6 w-6 text-[var(--primary)]" aria-label="Verified author" />}
            </h1>
            {author.bio ? (
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-[var(--muted-foreground)]">{author.bio}</p>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-[var(--muted-foreground)]">
              <span className="inline-flex items-center gap-1.5">
                <Library className="h-4 w-4" aria-hidden /> {author.novelCount} novels
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Users className="h-4 w-4" aria-hidden /> {formatCompactNumber(author.followerCount)} followers
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="h-4 w-4" aria-hidden /> Joined {formatDate(author.joinedAt)}
              </span>
              {author.website ? (
                <a
                  href={author.website}
                  target="_blank"
                  rel="noopener noreferrer nofollow"
                  className="inline-flex items-center gap-1.5 text-[var(--primary)] hover:underline"
                >
                  <Globe className="h-4 w-4" aria-hidden /> Website
                </a>
              ) : null}
            </div>
          </div>
        </div>
      </section>

      <section className="mt-10">
        <SectionHeader title="Novels by this author" />
        {novels.items.length > 0 ? (
          <>
            <NovelGrid novels={novels.items} className="grid-cols-2 sm:grid-cols-3 lg:grid-cols-4" />
            <Pagination meta={novels.meta} params={sp} basePath={`/authors/${author.slug}`} />
          </>
        ) : (
          <EmptyState
            title="No published novels yet"
            description="This author has not published a public novel."
            action={
              <Link href="/explore" className="text-sm text-[var(--primary)] hover:underline">
                Browse other stories
              </Link>
            }
          />
        )}
      </section>
    </div>
  );
}
