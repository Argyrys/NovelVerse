import type { Settings } from "meilisearch";
import type { NovelCardDTO } from "@/modules/novels/types";

/**
 * Novel search index: document shape, settings and mappers.
 *
 * Documents carry the full `NovelCardDTO` payload so search results never
 * need a follow-up DB read, plus:
 *   - searchable/filterable extras (author name, tag + genre slugs),
 *   - numeric epoch mirrors of date fields, because Meilisearch cannot
 *     deterministically sort nullable dates (nulls are dropped from sort).
 */

type SerializedDates = Omit<NovelCardDTO, "lastChapterAt" | "publishedAt" | "createdAt"> & {
  lastChapterAt: string | null;
  publishedAt: string | null;
  createdAt: string;
};

export type NovelSearchDocument = SerializedDates & {
  altTitle: string | null;
  authorPenName: string | null;
  genreSlugs: string[];
  tagNames: string[];
  tagSlugs: string[];
  ownerId: string | null;
  trendingScore: number;
  lastChapterAtEpoch: number;
  publishedAtEpoch: number;
  createdAtEpoch: number;
};

/** Index uid honours `MEILI_INDEX_PREFIX` so envs can share one Meilisearch. */
export function novelIndexUid(): string {
  return `${process.env.MEILI_INDEX_PREFIX ?? ""}novels`;
}

/**
 * Index settings.
 *
 * - `rankingRules` puts `sort` first so an explicit sort parameter wins over
 *   relevance; with no sort parameter the rule is a no-op and typo-tolerant
 *   relevance ordering applies.
 * - `typoTolerance` stays at its default (enabled): "ashwn" finds "ashen".
 */
export const NOVEL_INDEX_SETTINGS: Settings = {
  searchableAttributes: ["title", "altTitle", "authorPenName", "synopsis", "tagNames", "genres.name"],
  filterableAttributes: ["status", "origin", "language", "genreSlugs", "tagSlugs", "isAdult", "ownerId"],
  sortableAttributes: [
    "trendingScore",
    "ratingAvg",
    "ratingCount",
    "viewCount",
    "wordCount",
    "lastChapterAtEpoch",
    "publishedAtEpoch",
    "createdAtEpoch",
  ],
  rankingRules: ["sort", "words", "typo", "proximity", "attribute", "exactness"],
};

function toIso(value: Date | null): string | null {
  return value ? value.toISOString() : null;
}

function toEpoch(value: Date | null): number {
  return value ? value.getTime() : 0;
}

export type SearchDocumentExtras = {
  altTitle: string | null;
  tagNames: string[];
  tagSlugs: string[];
  ownerId: string | null;
  trendingScore: number;
};

/** Convert a catalog card into a Meilisearch document (dates serialized). */
export function toSearchDocument(card: NovelCardDTO, extras: SearchDocumentExtras): NovelSearchDocument {
  const { lastChapterAt, publishedAt, createdAt, ...rest } = card;
  return {
    ...rest,
    lastChapterAt: toIso(lastChapterAt),
    publishedAt: toIso(publishedAt),
    createdAt: createdAt.toISOString(),
    altTitle: extras.altTitle,
    authorPenName: card.author?.penName ?? null,
    genreSlugs: card.genres.map((genre) => genre.slug),
    tagNames: extras.tagNames,
    tagSlugs: extras.tagSlugs,
    ownerId: extras.ownerId,
    trendingScore: extras.trendingScore,
    lastChapterAtEpoch: toEpoch(lastChapterAt),
    publishedAtEpoch: toEpoch(publishedAt),
    createdAtEpoch: toEpoch(createdAt),
  };
}

function reviveDate(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** Convert a search hit back into the public card DTO (drops index internals). */
export function hitToNovelCard(doc: NovelSearchDocument): NovelCardDTO {
  return {
    id: doc.id,
    slug: doc.slug,
    title: doc.title,
    coverUrl: doc.coverUrl,
    synopsis: doc.synopsis,
    origin: doc.origin,
    status: doc.status,
    language: doc.language,
    ratingAvg: doc.ratingAvg,
    ratingCount: doc.ratingCount,
    chapterCount: doc.chapterCount,
    wordCount: doc.wordCount,
    viewCount: doc.viewCount,
    bookmarkCount: doc.bookmarkCount,
    isAdult: doc.isAdult,
    author: doc.author ?? null,
    genres: doc.genres ?? [],
    lastChapterAt: reviveDate(doc.lastChapterAt),
    publishedAt: reviveDate(doc.publishedAt),
    createdAt: reviveDate(doc.createdAt) ?? new Date(0),
  };
}
