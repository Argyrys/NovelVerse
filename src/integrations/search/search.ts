import type { FacetDistribution } from "meilisearch";
import { paginationMeta } from "@/server/api/http";
import type { NovelListParams, WhereContext } from "@/modules/novels/queries";
import type { NovelListResult } from "@/modules/novels/types";
import { getSearchClient } from "./client";
import { buildSearchRequest, type SearchRequest } from "./filters";
import { hitToNovelCard, novelIndexUid, type NovelSearchDocument } from "./novel-index";

/**
 * Keyword search with automatic database fallback.
 *
 * - `q` present  → Meilisearch (typo tolerance, facets, relevance ranking).
 *   If the index is unconfigured or unreachable the request transparently
 *   falls back to the database implementation, reported as `engine`.
 * - `q` absent   → plain catalog listing from the database.
 *
 * The index only contains public, non-draft novels, so owner/staff queries
 * (`includeUnpublished` / `ownerId`) always take the database path.
 */

export type SearchEngine = "meilisearch" | "database";

export type IndexSearchResult = {
  hits: NovelSearchDocument[];
  total: number;
  facets?: FacetDistribution;
};

export type CatalogResult = NovelListResult & {
  engine: SearchEngine;
  facets?: FacetDistribution;
};

export type SearchDeps = {
  queryIndex?: (request: SearchRequest) => Promise<IndexSearchResult>;
  queryDatabase?: (params: NovelListParams, ctx: WhereContext) => Promise<NovelListResult>;
};

/** Thrown when `MEILI_HOST` is not configured — not an error worth logging. */
class SearchNotConfiguredError extends Error {
  constructor() {
    super("Meilisearch is not configured (MEILI_HOST is unset).");
    this.name = "SearchNotConfiguredError";
  }
}

async function defaultQueryIndex(request: SearchRequest): Promise<IndexSearchResult> {
  const client = getSearchClient();
  if (!client) throw new SearchNotConfiguredError();

  const response = await client
    .index<NovelSearchDocument>(novelIndexUid())
    .search(request.q, {
      filter: request.filter,
      sort: request.sort,
      limit: request.limit,
      offset: request.offset,
      facets: [...request.facets],
    });

  return {
    hits: response.hits as NovelSearchDocument[],
    total: response.estimatedTotalHits,
    facets: response.facetDistribution,
  };
}

/** Database path. Imported lazily so this module stays free of a Prisma
 *  client at load time (keeps unit tests hermetic). */
async function defaultQueryDatabase(params: NovelListParams, ctx: WhereContext): Promise<NovelListResult> {
  const { listNovels } = await import("@/modules/novels/queries");
  return listNovels(params, ctx);
}

function clampPage(params: NovelListParams) {
  const page = Math.max(1, params.page ?? 1);
  const pageSize = Math.min(60, Math.max(1, params.pageSize ?? 24));
  return { page, pageSize };
}

/** Keyword search (Meilisearch) with a database fallback. */
export async function searchNovels(
  params: NovelListParams,
  ctx: WhereContext = {},
  deps: SearchDeps = {},
): Promise<CatalogResult> {
  const queryDatabase = deps.queryDatabase ?? defaultQueryDatabase;

  // The index only holds public novels — unpublished queries hit the DB.
  if (!params.includeUnpublished && !params.ownerId) {
    try {
      const queryIndex = deps.queryIndex ?? defaultQueryIndex;
      const result = await queryIndex(buildSearchRequest(params));
      const { page, pageSize } = clampPage(params);
      return {
        items: result.hits.map(hitToNovelCard),
        meta: paginationMeta(page, pageSize, result.total),
        engine: "meilisearch",
        facets: result.facets,
      };
    } catch (err) {
      if (!(err instanceof SearchNotConfiguredError)) {
        console.warn(
          "[search] index query failed, falling back to database:",
          err instanceof Error ? err.message : err,
        );
      }
    }
  }

  const fallback = await queryDatabase(params, ctx);
  return { ...fallback, engine: "database" };
}

/**
 * Unified catalog entry point used by pages and API routes:
 * keyword queries go through search, everything else is a plain listing.
 */
export async function catalogQuery(
  params: NovelListParams,
  ctx: WhereContext = {},
  deps: SearchDeps = {},
): Promise<CatalogResult> {
  if (params.q && params.q.trim().length > 0) {
    return searchNovels(params, ctx, deps);
  }

  const queryDatabase = deps.queryDatabase ?? defaultQueryDatabase;
  const result = await queryDatabase(params, ctx);
  return { ...result, engine: "database" };
}
