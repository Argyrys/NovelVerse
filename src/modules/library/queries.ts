import { prisma } from "@/server/db/prisma";
import { novelCardInclude, toNovelCard } from "@/modules/novels/mappers";
import type { NovelCardDTO } from "@/modules/novels/types";

/**
 * Library queries: the signed-in user's bookmarked novels and their
 * continue-reading entries (reading progress rows).
 */

export type LibraryEntry = {
  novel: NovelCardDTO;
  chapterId: string;
  percentage: number;
  updatedAt: Date;
};

export type LibraryData = {
  bookmarks: NovelCardDTO[];
  reading: LibraryEntry[];
};

export async function getLibraryData(userId: string): Promise<LibraryData> {
  const [bookmarks, reading] = await Promise.all([
    prisma.bookmark.findMany({
      where: { userId },
      include: { novel: { include: novelCardInclude } },
    }),
    prisma.readingProgress.findMany({
      where: { userId },
      orderBy: { updatedAt: "desc" },
      include: { novel: { include: novelCardInclude } },
    }),
  ]);

  const bookmarkNovels = bookmarks
    .map((entry) => entry.novel)
    .filter((novel) => novel && novel.deletedAt === null && novel.visibility === "PUBLIC" && novel.status !== "DRAFT")
    .map((novel) => toNovelCard(novel));

  const readingEntries: LibraryEntry[] = reading.map((entry) => ({
    novel: toNovelCard(entry.novel),
    chapterId: entry.chapterId,
    percentage: entry.percentage,
    updatedAt: entry.updatedAt,
  }));

  return { bookmarks: bookmarkNovels, reading: readingEntries };
}
