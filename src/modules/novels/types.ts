import type { PaginationMeta } from "@/server/api/http";

/** Client-facing data transfer objects for the catalog. */

export type NovelOrigin = "ORIGINAL" | "LICENSED" | "EXTERNAL_REFERENCE" | "AUTHORIZED_IMPORT";
export type NovelStatus = "DRAFT" | "ONGOING" | "COMPLETED" | "HIATUS" | "DROPPED";
export type ChapterStatus = "DRAFT" | "SCHEDULED" | "PUBLISHED" | "REMOVED";

export type GenreDTO = { name: string; slug: string; color: string | null };

export type AuthorDTO = {
  id: string;
  penName: string;
  slug: string;
  avatarUrl: string | null;
  verified: boolean;
  bio?: string | null;
};

export type NovelCardDTO = {
  id: string;
  slug: string;
  title: string;
  coverUrl: string | null;
  synopsis: string;
  origin: NovelOrigin;
  status: NovelStatus;
  language: string;
  ratingAvg: number;
  ratingCount: number;
  chapterCount: number;
  wordCount: number;
  viewCount: number;
  bookmarkCount: number;
  isAdult: boolean;
  author: AuthorDTO | null;
  genres: GenreDTO[];
  lastChapterAt: Date | null;
  publishedAt: Date | null;
  createdAt: Date;
};

export type NovelDetailDTO = NovelCardDTO & {
  altTitle: string | null;
  description: string | null;
  sourceUrl: string | null;
  tags: string[];
  owner: AuthorDTO | null;
  credits: Array<AuthorDTO & { role: string }>;
  rights: Array<{ holder: string; type: string; licenseUrl: string | null }>;
  completedAt: Date | null;
  translations: Array<{
    id: string;
    language: string;
    type: string;
    chapterCount: number;
    publishedCount: number;
  }>;
  isBookmarked: boolean;
};

export type ChapterSummaryDTO = {
  id: string;
  number: number;
  title: string;
  volume: number | null;
  status: ChapterStatus;
  wordCount: number;
  publishedAt: Date | null;
  scheduledAt: Date | null;
};

export type ChapterDetailDTO = {
  id: string;
  novelId: string;
  number: number;
  title: string;
  volume: number | null;
  content: string;
  wordCount: number;
  publishedAt: Date | null;
  novel: { id: string; slug: string; title: string; coverUrl: string | null; origin: NovelOrigin };
  prev: { id: string; number: number; title: string } | null;
  next: { id: string; number: number; title: string } | null;
  /** Present when this chapter is being served as a published translation. */
  translation?: { language: string; label: string } | null;
  /** Language requested via ?lang= — may differ from `translation` on fallback. */
  requestedLanguage?: string | null;
  /** Languages with at least one published translated chapter on this novel. */
  availableLanguages?: string[];
};

export type AuthorProfileDTO = {
  id: string;
  penName: string;
  slug: string;
  bio: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  website: string | null;
  verified: boolean;
  followerCount: number;
  novelCount: number;
};

export type NovelListResult = { items: NovelCardDTO[]; meta: PaginationMeta };
