import { prisma } from "@/server/db/prisma";
import type { Prisma } from "@prisma/client";
import { ApiError } from "@/server/api/http";
import type { ChapterDetailDTO } from "@/modules/novels/types";
import { novelCardInclude, toNovelCard } from "@/modules/novels/mappers";
import type { NovelCardDTO } from "@/modules/novels/types";

/**
 * Chapter reading queries.
 *
 * Visibility rules:
 *  - Only PUBLISHED chapters are readable by guests/readers.
 *  - Owners (and staff) may read their own DRAFT/SCHEDULED chapters.
 *  - EXTERNAL_REFERENCE novels never expose third-party text: they resolve to
 *    a source link instead of chapter content.
 */

type Viewer = { id: string; role: string; authorId: string | null } | null;

export async function getChapterForReading(chapterId: string, viewer: Viewer): Promise<ChapterDetailDTO> {
  const chapter = await prisma.chapter.findFirst({
    where: { id: chapterId, deletedAt: null },
    include: { novel: { select: { id: true, slug: true, title: true, coverUrl: true, origin: true, ownerId: true, visibility: true } } },
  });

  if (!chapter) throw ApiError.notFound("Chapter not found.");

  const isStaff = viewer?.role === "ADMIN" || viewer?.role === "MODERATOR";
  const isOwner = !!viewer && (viewer.id === chapter.novel.ownerId || viewer.authorId === chapter.novel.ownerId);

  if (chapter.novel.visibility !== "PUBLIC" && !isStaff && !isOwner) {
    throw ApiError.notFound("Chapter not found.");
  }

  if (chapter.status !== "PUBLISHED" && !isStaff && !isOwner) {
    throw ApiError.notFound("Chapter not found.");
  }

  const [prev, next] = await Promise.all([
    prisma.chapter.findFirst({
      where: { novelId: chapter.novelId, number: { lt: chapter.number }, status: "PUBLISHED", deletedAt: null },
      select: { id: true, number: true, title: true },
      orderBy: { number: "desc" },
    }),
    prisma.chapter.findFirst({
      where: { novelId: chapter.novelId, number: { gt: chapter.number }, status: "PUBLISHED", deletedAt: null },
      select: { id: true, number: true, title: true },
      orderBy: { number: "asc" },
    }),
  ]);

  return {
    id: chapter.id,
    novelId: chapter.novelId,
    number: chapter.number,
    title: chapter.title,
    volume: chapter.volume,
    content: chapter.content,
    wordCount: chapter.wordCount,
    publishedAt: chapter.publishedAt,
    novel: {
      id: chapter.novel.id,
      slug: chapter.novel.slug,
      title: chapter.novel.title,
      coverUrl: chapter.novel.coverUrl,
      origin: chapter.novel.origin,
    },
    prev: prev ? { id: prev.id, number: prev.number, title: prev.title } : null,
    next: next ? { id: next.id, number: next.number, title: next.title } : null,
  };
}

/** First published chapter of a novel (used by "Start reading"). */
export async function getFirstChapter(novelId: string): Promise<{ id: string; number: number } | null> {
  return prisma.chapter.findFirst({
    where: { novelId, status: "PUBLISHED", deletedAt: null },
    select: { id: true, number: true },
    orderBy: { number: "asc" },
  });
}

/** Continue-reading helper: last read chapter, else the first chapter. */
export type ReadingEntryPoint = {
  id: string;
  number: number;
  /** Saved progress on that chapter — present only when a row exists. */
  progress: { percentage: number; completed: boolean } | null;
};

export async function getReadingEntryPoint(
  novelId: string,
  userId?: string,
): Promise<ReadingEntryPoint | null> {
  if (userId) {
    const progress = await prisma.readingProgress.findUnique({
      where: { userId_novelId: { userId, novelId } },
      select: {
        percentage: true,
        completed: true,
        chapter: { select: { id: true, number: true, status: true } },
      },
    });
    if (progress && progress.chapter.status === "PUBLISHED") {
      return {
        id: progress.chapter.id,
        number: progress.chapter.number,
        progress: { percentage: progress.percentage, completed: progress.completed },
      };
    }
  }
  const first = await getFirstChapter(novelId);
  return first ? { ...first, progress: null } : null;
}

/** Similar-novels lookup reused by the reader sidebar. */
export async function getRelatedNovel(novelId: string): Promise<NovelCardDTO | null> {
  const novel = await prisma.novel.findUnique({
    where: { id: novelId },
    include: novelCardInclude,
  });
  return novel ? toNovelCard(novel) : null;
}

/** Chapter content statistics used by the editor and reader. */
export async function getChapterStats(novelId: string) {
  const stats = await prisma.chapter.aggregate({
    where: { novelId, status: "PUBLISHED", deletedAt: null },
    _count: { id: true },
    _sum: { wordCount: true },
  });
  return { chapterCount: stats._count.id ?? 0, wordCount: stats._sum.wordCount ?? 0 };
}

export type ChapterVisibilityFilter = Prisma.ChapterWhereInput;
