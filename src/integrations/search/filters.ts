import type { NovelListParams, NovelSort } from "@/modules/novels/queries";

/**
 * Pure builders for Meilisearch query parameters.
 * Kept dependency-free so they can be unit tested without a search server.
 */

/** Facet attributes requested alongside every keyword search. */
export const SEARCH_FACETS = ["genreSlugs"] as const;

/** Escape a value for use inside a Meilisearch filter expression. */
function escapeFilterValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

/** Build the Meilisearch `filter` expression (AND of equality clauses). */
export function buildFilter(
  params: Pick<NovelListParams, "genre" | "tag" | "status" | "origin" | "language">,
): string | undefined {
  const clauses: string[] = [];
  if (params.genre) clauses.push(`genreSlugs = "${escapeFilterValue(params.genre)}"`);
  if (params.tag) clauses.push(`tagSlugs = "${escapeFilterValue(params.tag)}"`);
  if (params.status) clauses.push(`status = "${escapeFilterValue(params.status)}"`);
  if (params.origin) clauses.push(`origin = "${escapeFilterValue(params.origin)}"`);
  if (params.language) clauses.push(`language = "${escapeFilterValue(params.language)}"`);
  return clauses.length > 0 ? clauses.join(" AND ") : undefined;
}

/**
 * Map catalog sorts onto index sort expressions. Mirrors `SORT_ORDER` in
 * `src/modules/novels/queries.ts`, using the epoch mirrors of date fields.
 */
const SORT_EXPRESSIONS: Record<NovelSort, string[]> = {
  TRENDING: ["trendingScore:desc", "ratingAvg:desc"],
  LATEST: ["lastChapterAtEpoch:desc", "publishedAtEpoch:desc"],
  POPULAR: ["viewCount:desc"],
  RATING: ["ratingAvg:desc", "ratingCount:desc"],
  NEWEST: ["createdAtEpoch:desc"],
  WORDS: ["wordCount:desc"],
};

export function buildSort(sort?: NovelSort): string[] | undefined {
  return sort ? SORT_EXPRESSIONS[sort] : undefined;
}

export type SearchRequest = {
  q: string;
  filter?: string;
  sort?: string[];
  limit: number;
  offset: number;
  facets: string[];
};

/** Build a complete search request from catalog list params. */
export function buildSearchRequest(params: NovelListParams): SearchRequest {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(60, Math.max(1, params.pageSize ?? 24));
  return {
    q: params.q?.trim() ?? "",
    filter: buildFilter(params),
    sort: buildSort(params.sort),
    limit: pageSize,
    offset: (page - 1) * pageSize,
    facets: [...SEARCH_FACETS],
  };
}
