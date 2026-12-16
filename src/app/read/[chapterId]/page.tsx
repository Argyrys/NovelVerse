import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ApiError } from "@/server/api/http";
import { getCurrentUser } from "@/modules/auth/session";
import { getChapterForReading } from "@/modules/chapters/queries";
import { getChapterResume } from "@/modules/progress/queries";
import {
  getPublishedChapterTranslation,
  getPublishedTranslationLanguages,
} from "@/modules/translations/queries";
import { languageLabel } from "@/modules/translations/languages";
import { languageCodeSchema } from "@/modules/translations/schema";
import { firstParam } from "@/lib/search-params";
import { prisma } from "@/server/db/prisma";
import { listComments } from "@/modules/community/queries";
import { commentListQuerySchema } from "@/modules/community/schema";
import { Reader } from "@/components/reader/reader";
import { CommentThread } from "@/components/community/comment-thread";

type Props = {
  params: Promise<{ chapterId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

/** Reading progress and view tracking require a per-request render. */
export const dynamic = "force-dynamic";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { chapterId } = await params;
  try {
    const user = await getCurrentUser();
    const chapter = await getChapterForReading(
      chapterId,
      user ? { id: user.id, role: user.role, authorId: user.authorId } : null,
    );
    return {
      title: `Ch. ${chapter.number}: ${chapter.title} — ${chapter.novel.title}`,
      description: `Read ${chapter.title}, chapter ${chapter.number} of ${chapter.novel.title}.`,
    };
  } catch {
    return { title: "Chapter not found" };
  }
}

/**
 * Reader route. Deliberately outside the `(site)` route group so the reading
 * surface has no site chrome (distraction-free), while still sharing the
 * root layout (fonts, toasts).
 */
export default async function ReadPage({ params, searchParams }: Props) {
  const { chapterId } = await params;
  const sp = await searchParams;
  const user = await getCurrentUser();

  // Optional translation edition: /read/:chapterId?lang=es
  const langRaw = firstParam(sp.lang)?.trim().toLowerCase();
  const lang = langRaw && languageCodeSchema.safeParse(langRaw).success ? langRaw : null;

  let chapter;
  try {
    chapter = await getChapterForReading(
      chapterId,
      user ? { id: user.id, role: user.role, authorId: user.authorId } : null,
    );
  } catch (err) {
    if (err instanceof ApiError && err.status === 404) notFound();
    throw err;
  }

  // Swap in the published translation when one exists for the requested
  // language; otherwise keep the original and let the reader explain why.
  const [availableLanguages, served] = await Promise.all([
    getPublishedTranslationLanguages(chapter.novelId),
    lang ? getPublishedChapterTranslation(chapter.id, lang) : Promise.resolve(null),
  ]);

  const view = {
    ...chapter,
    ...(served && lang
      ? {
          title: served.title,
          content: served.content,
          wordCount: served.wordCount,
          translation: { language: lang, label: languageLabel(lang) },
        }
      : {}),
    requestedLanguage: lang,
    availableLanguages,
  };

  // Record the view (cheap denormalized counters used by rankings/analytics).
  await prisma.novel.update({
    where: { id: chapter.novelId },
    data: { viewCount: { increment: 1 }, dailyViews: { increment: 1 }, weeklyViews: { increment: 1 } },
  });

  const settings = user
    ? await prisma.userSettings.findUnique({ where: { userId: user.id } })
    : null;

  // Saved position in THIS chapter, if any — the reader restores it on open.
  const resume = user ? await getChapterResume(user.id, chapter.novelId, chapter.id) : null;

  // Discussion thread rendered inside the reader's themed footer slot.
  // Draft/unpublished previews have no public comment surface (404 guard).
  let comments = null;
  try {
    comments = await listComments(
      { chapterId: chapter.id },
      commentListQuerySchema.parse({}),
      user,
    );
  } catch {
    comments = null;
  }

  return (
    <Reader
      chapter={view}
      isLoggedIn={!!user}
      resume={resume}
      footer={
        comments ? (
          <div className="mx-auto px-4 pb-16 sm:px-6" style={{ maxWidth: "760px" }}>
            <div className="border-t border-[var(--border)] pt-8">
              <CommentThread target={{ chapterId: chapter.id }} initial={comments} heading="Chapter comments" />
            </div>
          </div>
        ) : null
      }
      serverPrefs={
        settings
          ? {
              fontSize: settings.fontSize,
              fontFamily: settings.fontFamily as "serif" | "sans" | "mono",
              lineHeight: settings.lineHeight,
              readingWidth: settings.readingWidth,
              theme: settings.theme as "dark" | "light" | "sepia",
            }
          : null
      }
    />
  );
}
