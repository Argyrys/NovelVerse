import { handleApiError, ok, parseSearchParams } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { catalogQuery } from "@/integrations/search";
import { searchQuerySchema } from "@/modules/novels/schema";
import { getCurrentUser } from "@/modules/auth/session";

/**
 * GET /api/search?q=...&genre=&status=&origin=&sort=&limit=
 *
 * Keyword search backed by Meilisearch (typo tolerance, facets, relevance
 * ranking) with an automatic database fallback — the `engine` field in the
 * response reports which one served the request.
 */
export async function GET(request: Request) {
  try {
    await enforceRateLimit(request, "api:search", { limit: 60, windowMs: 60_000 });

    const query = parseSearchParams(request, searchQuerySchema);
    const user = await getCurrentUser();

    const result = await catalogQuery(
      {
        q: query.q,
        genre: query.genre,
        tag: query.tag,
        status: query.status,
        origin: query.origin,
        sort: query.sort,
        page: 1,
        pageSize: query.limit,
        includeUnpublished: false,
      },
      { viewerId: user?.id, viewerRole: user?.role },
    );

    return ok({
      query: query.q,
      items: result.items,
      meta: result.meta,
      engine: result.engine,
      ...(result.facets ? { facets: result.facets } : {}),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
