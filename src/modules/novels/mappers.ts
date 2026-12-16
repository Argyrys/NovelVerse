import type { Prisma } from "@prisma/client";
import type {
  AuthorDTO,
  ChapterSummaryDTO,
  GenreDTO,
  NovelCardDTO,
  NovelDetailDTO,
} from "./types";

/** Shared Prisma include shapes + mappers that convert records into DTOs. */

export const novelCardInclude = {
  genres: { include: { genre: true }, take: 4, orderBy: { genre: { order: "asc" } as const } },
  credits: {
    include: { author: true },
    orderBy: { order: "asc" as const },
    take: 3,
  },
  owner: true,
} satisfies Prisma.NovelInclude;

export type NovelCardRecord = Prisma.NovelGetPayload<{ include: typeof novelCardInclude }>;

export const novelDetailInclude = {
  ...novelCardInclude,
  genres: { include: { genre: true }, orderBy: { genre: { order: "asc" } as const } },
  tags: { include: { tag: true } },
  rights: true,
  sources: { include: { source: true } },
  translations: { include: { chapters: { select: { status: true } } } },
} satisfies Prisma.NovelInclude;

export type NovelDetailRecord = Prisma.NovelGetPayload<{ include: typeof novelDetailInclude }>;

export function toAuthorDTO(author: {
  id: string;
  penName: string;
  slug: string;
  avatarUrl: string | null;
  verified: boolean;
  bio?: string | null;
}): AuthorDTO {
  return {
    id: author.id,
    penName: author.penName,
    slug: author.slug,
    avatarUrl: author.avatarUrl,
    verified: author.verified,
    bio: author.bio ?? null,
  };
}

export function toGenreDTO(genre: { name: string; slug: string; color: string | null }): GenreDTO {
  return { name: genre.name, slug: genre.slug, color: genre.color };
}

export function toNovelCard(novel: NovelCardRecord): NovelCardDTO {
  const primaryAuthor =
    novel.credits.find((credit) => credit.role === "AUTHOR")?.author ??
    novel.owner ??
    novel.credits[0]?.author ??
    null;

  return {
    id: novel.id,
    slug: novel.slug,
    title: novel.title,
    coverUrl: novel.coverUrl,
    synopsis: novel.synopsis,
    origin: novel.origin,
    status: novel.status,
    language: novel.language,
    ratingAvg: novel.ratingAvg,
    ratingCount: novel.ratingCount,
    chapterCount: novel.chapterCount,
    wordCount: novel.wordCount,
    viewCount: novel.viewCount,
    bookmarkCount: novel.bookmarkCount,
    isAdult: novel.isAdult,
    author: primaryAuthor ? toAuthorDTO(primaryAuthor) : null,
    genres: novel.genres.map((entry) => toGenreDTO(entry.genre)),
    lastChapterAt: novel.lastChapterAt,
    publishedAt: novel.publishedAt,
    createdAt: novel.createdAt,
  };
}

export function toNovelDetail(novel: NovelDetailRecord): NovelDetailDTO {
  const card = toNovelCard(novel);

  const translations = novel.translations.map((translation) => ({
    id: translation.id,
    language: translation.targetLanguage,
    type: translation.type,
    chapterCount: translation.chapters.length,
    publishedCount: translation.chapters.filter((chapter) => chapter.status === "PUBLISHED").length,
  }));

  return {
    ...card,
    altTitle: novel.altTitle,
    description: novel.description,
    sourceUrl: novel.sourceUrl,
    tags: novel.tags.map((entry) => entry.tag.name),
    owner: novel.owner ? toAuthorDTO(novel.owner) : null,
    credits: novel.credits.map((credit) => ({ ...toAuthorDTO(credit.author), role: credit.role })),
    rights: novel.rights.map((right) => ({
      holder: right.holder,
      type: right.type,
      licenseUrl: right.licenseUrl,
    })),
    completedAt: novel.completedAt,
    translations,
    isBookmarked: false,
  };
}

export function toChapterSummary(chapter: {
  id: string;
  number: number;
  title: string;
  volume: number | null;
  status: ChapterSummaryDTO["status"];
  wordCount: number;
  publishedAt: Date | null;
  scheduledAt: Date | null;
}): ChapterSummaryDTO {
  return {
    id: chapter.id,
    number: chapter.number,
    title: chapter.title,
    volume: chapter.volume,
    status: chapter.status,
    wordCount: chapter.wordCount,
    publishedAt: chapter.publishedAt,
    scheduledAt: chapter.scheduledAt,
  };
}
