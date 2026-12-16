import { prisma } from "@/server/db/prisma";
import type { ResumeState } from "./helpers";

/**
 * Reading-progress queries.
 *
 * Progress is stored one row per (user, novel) and always points at the
 * chapter the reader is currently in, which makes it double as the
 * "continue reading" entry point.
 */

/** Saved scroll position for one specific chapter (used to resume on open). */
export async function getChapterResume(
  userId: string,
  novelId: string,
  chapterId: string,
): Promise<ResumeState | null> {
  const progress = await prisma.readingProgress.findFirst({
    where: { userId, novelId, chapterId },
    select: { position: true, percentage: true, completed: true },
  });
  if (!progress) return null;
  return {
    position: progress.position,
    percentage: progress.percentage,
    completed: progress.completed,
  };
}

/** Single novel progress row for the REST API (null when never opened). */
export async function getReadingProgress(userId: string, novelId: string) {
  return prisma.readingProgress.findUnique({
    where: { userId_novelId: { userId, novelId } },
    select: {
      novelId: true,
      chapterId: true,
      percentage: true,
      position: true,
      completed: true,
      updatedAt: true,
      chapter: { select: { id: true, number: true, title: true } },
    },
  });
}

/** Most recent progress across all novels (resume lists, future library). */
export async function listReadingProgress(userId: string, limit = 20) {
  return prisma.readingProgress.findMany({
    where: { userId },
    orderBy: { updatedAt: "desc" },
    take: limit,
    select: {
      novelId: true,
      chapterId: true,
      percentage: true,
      position: true,
      completed: true,
      updatedAt: true,
      novel: { select: { id: true, slug: true, title: true, coverUrl: true } },
      chapter: { select: { id: true, number: true, title: true } },
    },
  });
}
