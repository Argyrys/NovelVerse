import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import {
  BookOpen,
  CalendarDays,
  Clock,
  ExternalLink,
  Eye,
  Layers,
  Library,
  Star,
  Type,
} from "lucide-react";
import { getCurrentUser } from "@/modules/auth/session";
import {
  getChapterList,
  getNovelBySlug,
  getSimilarNovelsForSlug,
} from "@/modules/novels/queries";
import { getReadingEntryPoint } from "@/modules/chapters/queries";
import { getPublishedTranslationChapters } from "@/modules/translations/queries";
import { canCreateTranslation } from "@/modules/translations/permissions";
import { languageLabel } from "@/modules/translations/languages";
import { languageCodeSchema } from "@/modules/translations/schema";
import { novelListQuerySchema } from "@/modules/novels/schema";
import { commentListQuerySchema } from "@/modules/community/schema";
import { getNovelReviewSummary, getOwnReview, listReviews } from "@/modules/community/queries";
import { canReviewNovel } from "@/modules/community/permissions";
import { ReviewSection } from "@/components/community/review-section";
import { parseSearchParams, firstParam, withParams } from "@/lib/search-params";
import {
  formatDate,
  formatCompactNumber,
  formatNumber,
  formatRating,
  formatWordCount,
} from "@/lib/format";
import { OriginBadge, originHint } from "@/components/novel/origin-badge";
import { StatusBadge } from "@/components/novel/status-badge";
import { Rating } from "@/components/novel/rating";
import { ChapterList } from "@/components/novel/chapter-list";
import { NovelGrid } from "@/components/novel/novel-grid";
import { BookmarkButton } from "@/components/novel/bookmark-button";
import { Pagination } from "@/components/novel/pagination";
import { SectionHeader } from "@/components/novel/section-header";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Separator } from "@/components/ui/separator";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { BadgeCheck } from "lucide-react";

type Props = {
  params: Promise<{ slug: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const novel = await getNovelBySlug(slug);
  if (!novel) return { title: "Novel not found" };
  return {
    title: novel.title,
    description: novel.synopsis.slice(0, 300),
    openGraph: { title: novel.title, description: novel.synopsis.slice(0, 200) },
  };
}

function Stat({ icon: Icon, label, value }: { icon: React.ElementType; label: string; value: string }) {
  return (
    <div className="flex flex-col gap-0.5 rounded-md border border-[var(--border)] bg-[var(--background)] px-3 py-2">
      <span className="flex items-center gap-1.5 text-[11px] uppercase tracking-wider text-[var(--muted-foreground)]">
        <Icon className="h-3.5 w-3.5" aria-hidden /> {label}
      </span>
      <span className="text-sm font-medium text-foreground">{value}</span>
    </div>
  );
}

export default async function NovelDetailPage({ params, searchParams }: Props) {
  const { slug } = await params;
  const sp = await searchParams;
  const user = await getCurrentUser();

  const isStaff = user?.role === "ADMIN" || user?.role === "MODERATOR";
  const novel = await getNovelBySlug(slug, { viewerId: user?.id, includeUnpublished: isStaff });
  if (!novel) notFound();

  const isOwner = !!user && !!novel.owner && user.authorId === novel.owner.id;
  const canSeeUnpublished = isStaff || isOwner;

  const chapterQuery =
    parseSearchParams(novelListQuerySchema, sp) ?? novelListQuerySchema.parse({});
  const chapterPage = chapterQuery.page;

  // Translation edition selected via ?lang= (validated, stored lowercase).
  const langRaw = firstParam(sp.lang)?.trim().toLowerCase();
  const lang = langRaw && languageCodeSchema.safeParse(langRaw).success ? langRaw : null;

  const [chapters, entryPoint, similar, translatedChapters] = await Promise.all([
    getChapterList(novel.id, { page: chapterPage, pageSize: 50, includeUnpublished: canSeeUnpublished }),
    getReadingEntryPoint(novel.id, user?.id),
    getSimilarNovelsForSlug(novel.slug, 6),
    lang ? getPublishedTranslationChapters(novel.id, lang) : Promise.resolve(null),
  ]);

  const translated = translatedChapters
    ? Object.fromEntries(translatedChapters.map((entry) => [entry.chapterId, entry.title]))
    : undefined;
  const langQuery = lang ? `?lang=${lang}` : "";
  const showTranslateLink = canCreateTranslation(user);

  const isExternal = novel.origin === "EXTERNAL_REFERENCE";
  const tabRaw = firstParam(sp.tab);
  const activeTab =
    tabRaw === "details" ? "details" : tabRaw === "reviews" ? "reviews" : "chapters";

  // Reviews tab data (server-rendered first page; the client section pages via API).
  const reviewQuery =
    parseSearchParams(commentListQuerySchema, sp) ?? commentListQuerySchema.parse({});
  const [reviews, reviewSummary, ownReview] =
    activeTab === "reviews"
      ? await Promise.all([
          listReviews(novel.id, reviewQuery, user),
          getNovelReviewSummary(novel.id),
          user ? getOwnReview(novel.id, user.id) : Promise.resolve(null),
        ])
      : [null, null, null];

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6">
      <nav aria-label="Breadcrumb" className="mb-4 text-xs text-[var(--muted-foreground)]">
        <Link href="/" className="hover:text-[var(--primary)]">
          Home
        </Link>{" "}
        /{" "}
        <Link href="/explore" className="hover:text-[var(--primary)]">
          Explore
        </Link>{" "}
        / <span className="text-foreground">{novel.title}</span>
      </nav>

      {/* ---------- Header ---------- */}
      <section className="grid gap-6 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-7 lg:grid-cols-[220px_1fr]">
        <div className="mx-auto w-48 overflow-hidden rounded-lg border border-[var(--border)] lg:mx-0 lg:w-full">
          <div className="relative aspect-[2/3] w-full bg-[var(--surface-elevated)]">
            {novel.coverUrl ? (
              <Image
                src={novel.coverUrl}
                alt={`${novel.title} cover`}
                fill
                priority
                sizes="(max-width: 1024px) 192px, 220px"
                className="object-cover"
              />
            ) : (
              <div className="flex h-full items-center justify-center">
                <BookOpen className="h-10 w-10 text-[var(--muted-foreground)]" aria-hidden />
              </div>
            )}
          </div>
        </div>

        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <OriginBadge origin={novel.origin} title={originHint(novel.origin)} />
            <StatusBadge status={novel.status} />
            {novel.isAdult ? (
              <Badge variant="destructive" className="text-[10px] uppercase tracking-wider">
                18+
              </Badge>
            ) : null}
            <Badge variant="outline" className="text-[10px] uppercase tracking-wider">
              {novel.language.toUpperCase()}
            </Badge>
          </div>

          <h1 className="mt-3 font-display text-3xl font-semibold leading-tight tracking-tight text-foreground text-balance sm:text-4xl">
            {novel.title}
          </h1>
          {novel.altTitle ? (
            <p className="mt-1 text-sm text-[var(--muted-foreground)]">{novel.altTitle}</p>
          ) : null}

          {novel.credits.length > 0 && (
            <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-[var(--muted-foreground)]">
              {novel.credits.map((credit, index) => (
                <span key={`${credit.id}-${credit.role}`}>
                  {index > 0 ? " · " : ""}
                  <Link href={`/authors/${credit.slug}`} className="text-[var(--secondary)] hover:text-[var(--primary)]">
                    {credit.penName}
                  </Link>
                  <span className="text-xs"> ({credit.role.toLowerCase()})</span>
                </span>
              ))}
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-3 text-sm text-[var(--muted-foreground)]">
            <Rating value={novel.ratingAvg} count={novel.ratingCount} size="md" />
            <span className="inline-flex items-center gap-1.5">
              <Layers className="h-4 w-4" aria-hidden /> {formatCompactNumber(novel.chapterCount)} chapters
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Type className="h-4 w-4" aria-hidden /> {formatWordCount(novel.wordCount)}
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Eye className="h-4 w-4" aria-hidden /> {formatCompactNumber(novel.viewCount)} views
            </span>
            <span className="inline-flex items-center gap-1.5">
              <CalendarDays className="h-4 w-4" aria-hidden />{" "}
              {novel.status === "COMPLETED"
                ? `Completed ${formatDate(novel.completedAt)}`
                : `Updated ${formatDate(novel.lastChapterAt ?? novel.publishedAt)}`}
            </span>
          </div>

          <p className="mt-4 max-w-3xl text-sm leading-relaxed text-[var(--muted-foreground)] sm:text-[0.95rem]">
            {novel.synopsis}
          </p>

          {/* Actions */}
          <div className="mt-5 flex flex-wrap gap-3">
            {isExternal ? (
              <Button asChild size="lg">
                <a href={novel.sourceUrl ?? "#"} target="_blank" rel="noopener noreferrer nofollow">
                  <ExternalLink className="h-4 w-4" aria-hidden /> Read at original source
                </a>
              </Button>
            ) : entryPoint ? (
              <Button asChild size="lg">
                <Link href={`/read/${entryPoint.id}${langQuery}`}>
                  <BookOpen className="h-4 w-4" aria-hidden />
                  {entryPoint.progress && !entryPoint.progress.completed
                    ? `Continue · Ch. ${entryPoint.number} · ${Math.round(entryPoint.progress.percentage)}%`
                    : entryPoint.progress?.completed
                      ? `Read again · Ch. ${entryPoint.number}`
                      : "Start reading"}
                </Link>
              </Button>
            ) : (
              <Button size="lg" disabled>
                <BookOpen className="h-4 w-4" aria-hidden /> No chapters yet
              </Button>
            )}
            <BookmarkButton novelId={novel.id} initialBookmarked={novel.isBookmarked} />
          </div>

          {isExternal && (
            <p className="mt-3 max-w-2xl rounded-md border border-[var(--border)] bg-[var(--background)] p-3 text-xs leading-relaxed text-[var(--muted-foreground)]">
              <strong className="text-foreground">External reference.</strong> NovelVerse stores
              metadata and a link only — chapter text is hosted by the original source and is not
              republished here.
            </p>
          )}
        </div>
      </section>

      {/* ---------- Stats strip ---------- */}
      <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-6">
        <Stat icon={Star} label="Rating" value={`${formatRating(novel.ratingAvg)} / 5`} />
        <Stat icon={Layers} label="Chapters" value={formatNumber(novel.chapterCount)} />
        <Stat icon={Type} label="Words" value={formatCompactNumber(novel.wordCount)} />
        <Stat icon={Eye} label="Views" value={formatCompactNumber(novel.viewCount)} />
        <Stat icon={Library} label="Bookmarks" value={formatCompactNumber(novel.bookmarkCount)} />
        <Stat icon={Clock} label="Language" value={novel.language.toUpperCase()} />
      </div>

      {/* ---------- Tabs ---------- */}
      <div className="mt-8 grid gap-8 lg:grid-cols-[1fr_320px]">
        <div className="min-w-0">
          <div className="mb-4 flex gap-1 border-b border-[var(--border)]" role="tablist">
            <Link
              href={withParams(`/novels/${novel.slug}`, { tab: null, lang }, sp)}
              role="tab"
              aria-selected={activeTab === "chapters"}
              className={`border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
                activeTab === "chapters"
                  ? "border-[var(--primary)] text-foreground"
                  : "border-transparent text-[var(--muted-foreground)] hover:text-foreground"
              }`}
            >
              Chapters ({novel.chapterCount})
            </Link>
            <Link
              href={withParams(`/novels/${novel.slug}`, { tab: "details", lang }, sp)}
              role="tab"
              aria-selected={activeTab === "details"}
              className={`border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
                activeTab === "details"
                  ? "border-[var(--primary)] text-foreground"
                  : "border-transparent text-[var(--muted-foreground)] hover:text-foreground"
              }`}
            >
              Details
            </Link>
            <Link
              href={withParams(`/novels/${novel.slug}`, { tab: "reviews", lang }, sp)}
              role="tab"
              aria-selected={activeTab === "reviews"}
              className={`border-b-2 px-4 py-2.5 text-sm font-medium transition-colors ${
                activeTab === "reviews"
                  ? "border-[var(--primary)] text-foreground"
                  : "border-transparent text-[var(--muted-foreground)] hover:text-foreground"
              }`}
            >
              Reviews ({reviewSummary?.count ?? novel.ratingCount})
            </Link>
          </div>

          {activeTab === "chapters" ? (
            chapters.items.length > 0 ? (
              <>
                {lang ? (
                  <p className="mb-3 rounded-md border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs leading-relaxed text-[var(--muted-foreground)]">
                    Viewing the <span className="text-foreground">{languageLabel(lang)}</span>{" "}
                    edition — chapters without a published translation are disabled.{" "}
                    <Link
                      href={withParams(`/novels/${novel.slug}`, { lang: null }, sp)}
                      className="text-[var(--primary)] hover:underline"
                    >
                      Back to original
                    </Link>
                  </p>
                ) : null}
                <ChapterList
                  chapters={chapters.items}
                  progress={
                    entryPoint?.progress
                      ? { number: entryPoint.number, percentage: entryPoint.progress.percentage }
                      : null
                  }
                  lang={lang}
                  translated={translated}
                />
                <Pagination meta={chapters.meta} params={sp} basePath={`/novels/${novel.slug}`} />
              </>
            ) : (
              <EmptyState
                title="No chapters published yet"
                description={
                  canSeeUnpublished
                    ? "Chapters appear here once you publish them from the author studio."
                    : "The first chapter has not been released. Check back soon."
                }
              />
            )
          ) : activeTab === "reviews" && reviews && reviewSummary ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-4">
                <div>
                  <p className="text-sm text-[var(--muted-foreground)]">
                    {reviewSummary.count === 0
                      ? "No ratings yet"
                      : `${reviewSummary.avg.toFixed(1)} average from ${reviewSummary.count} rating${reviewSummary.count === 1 ? "" : "s"}`}
                  </p>
                  <p className="mt-0.5 text-xs text-[var(--muted-foreground)]">
                    Reviews are from readers with an account — authors cannot review their own work.
                  </p>
                </div>
                <Rating value={reviewSummary.avg} count={reviewSummary.count} size="md" />
              </div>
              <ReviewSection
                novelId={novel.id}
                initialItems={reviews.items}
                initialMeta={reviews.meta}
                viewerId={user?.id ?? null}
                isLoggedIn={!!user}
                canReview={canReviewNovel(user, { ownerId: novel.owner?.id ?? null })}
                canModerate={isStaff}
                existing={ownReview}
              />
            </div>
          ) : (
            <div className="space-y-6 rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
              <div>
                <h2 className="font-display text-lg font-semibold text-foreground">Synopsis</h2>
                <p className="mt-2 text-sm leading-relaxed text-[var(--muted-foreground)]">{novel.synopsis}</p>
              </div>
              {novel.description ? (
                <div>
                  <h2 className="font-display text-lg font-semibold text-foreground">Description</h2>
                  <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-[var(--muted-foreground)]">
                    {novel.description}
                  </p>
                </div>
              ) : null}

              <Separator />

              <div>
                <h2 className="font-display text-lg font-semibold text-foreground">Genres & tags</h2>
                <div className="mt-2 flex flex-wrap gap-2">
                  {novel.genres.map((genre) => (
                    <Link key={genre.slug} href={`/genres/${genre.slug}`}>
                      <Badge variant="default">{genre.name}</Badge>
                    </Link>
                  ))}
                  {novel.tags.map((tag) => (
                    <Link key={tag} href={`/explore?tag=${encodeURIComponent(tag)}`}>
                      <Badge variant="muted">#{tag}</Badge>
                    </Link>
                  ))}
                  {novel.genres.length === 0 && novel.tags.length === 0 ? (
                    <span className="text-sm text-[var(--muted-foreground)]">No genres or tags yet.</span>
                  ) : null}
                </div>
              </div>

              {novel.rights.length > 0 && (
                <>
                  <Separator />
                  <div>
                    <h2 className="font-display text-lg font-semibold text-foreground">Rights & attribution</h2>
                    <ul className="mt-2 space-y-1.5 text-sm text-[var(--muted-foreground)]">
                      {novel.rights.map((right, index) => (
                        <li key={index}>
                          <span className="text-foreground">{right.holder}</span> — {right.type}
                          {right.licenseUrl ? (
                            <>
                              {" · "}
                              <a
                                href={right.licenseUrl}
                                target="_blank"
                                rel="noopener noreferrer nofollow"
                                className="text-[var(--primary)] hover:underline"
                              >
                                license
                              </a>
                            </>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  </div>
                </>
              )}
            </div>
          )}
        </div>

        {/* ---------- Sidebar ---------- */}
        <aside className="space-y-6">
          {novel.owner ? (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
              <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                Author
              </h2>
              <Link href={`/authors/${novel.owner.slug}`} className="mt-3 flex items-center gap-3 group">
                <Avatar className="h-12 w-12 border border-[var(--border)]">
                  {novel.owner.avatarUrl ? <AvatarImage src={novel.owner.avatarUrl} alt="" /> : null}
                  <AvatarFallback>{novel.owner.penName.slice(0, 2).toUpperCase()}</AvatarFallback>
                </Avatar>
                <div>
                  <p className="flex items-center gap-1 font-medium text-foreground group-hover:text-[var(--primary)]">
                    {novel.owner.penName}
                    {novel.owner.verified ? (
                      <BadgeCheck className="h-4 w-4 text-[var(--primary)]" aria-label="Verified" />
                    ) : null}
                  </p>
                  <p className="text-xs text-[var(--muted-foreground)]">View profile</p>
                </div>
              </Link>
              {novel.owner.bio ? (
                <p className="mt-3 line-clamp-4 text-sm leading-relaxed text-[var(--muted-foreground)]">
                  {novel.owner.bio}
                </p>
              ) : null}
            </div>
          ) : null}

          {(novel.translations.length > 0 || showTranslateLink) && (
            <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5">
              <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
                Editions
              </h2>
              <ul className="mt-3 space-y-2 text-sm">
                <li className="flex items-center justify-between gap-2">
                  <Link
                    href={`/novels/${novel.slug}`}
                    className={
                      lang
                        ? "text-foreground transition-colors hover:text-[var(--primary)]"
                        : "text-[var(--primary)]"
                    }
                  >
                    Original ({novel.language.toUpperCase()})
                  </Link>
                  <Badge variant="gold">Original</Badge>
                </li>
                {novel.translations.map((translation) => {
                  const active = lang === translation.language;
                  const available = translation.publishedCount > 0;
                  const label = `${languageLabel(translation.language)} · ${
                    translation.type === "MACHINE" ? "MTL" : "Human"
                  }`;
                  return (
                    <li key={translation.id} className="flex items-center justify-between gap-2">
                      {available ? (
                        <Link
                          href={`/novels/${novel.slug}?lang=${translation.language}`}
                          className={
                            active
                              ? "text-[var(--primary)]"
                              : "text-foreground transition-colors hover:text-[var(--primary)]"
                          }
                        >
                          {label}
                        </Link>
                      ) : (
                        <span className="text-[var(--muted-foreground)]">{label}</span>
                      )}
                      <Badge variant={available ? "muted" : "outline"}>
                        {available ? `${translation.publishedCount} ch.` : "in progress"}
                      </Badge>
                    </li>
                  );
                })}
              </ul>
              {showTranslateLink ? (
                <Link
                  href={`/translate?novel=${novel.id}`}
                  className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-[var(--secondary)] transition-colors hover:text-[var(--primary)]"
                >
                  Translate this novel →
                </Link>
              ) : null}
            </div>
          )}

          <div className="rounded-lg border border-[var(--border)] bg-[var(--surface)] p-5 text-xs leading-relaxed text-[var(--muted-foreground)]">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-[var(--muted-foreground)]">
              Content policy
            </h2>
            <p className="mt-2">
              Origin: <span className="text-foreground">{novel.origin.replace(/_/g, " ").toLowerCase()}</span>.
              {originHint(novel.origin)} If you believe this page infringes your rights, contact{" "}
              <a href="mailto:copyright@novelverse.app" className="text-[var(--primary)] hover:underline">
                copyright@novelverse.app
              </a>
              .
            </p>
          </div>
        </aside>
      </div>

      {/* ---------- Similar ---------- */}
      {similar.length > 0 && (
        <section className="mt-14">
          <SectionHeader title="Similar novels" description="More stories in the same vein." />
          <NovelGrid novels={similar} />
        </section>
      )}
    </div>
  );
}
