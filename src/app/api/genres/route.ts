import { handleApiError, ok, parseSearchParams } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { listGenres } from "@/modules/novels/queries";
import { z } from "zod";

const querySchema = z.object({
  withCounts: z.coerce.boolean().default(true),
});

/**
 * GET /api/genres
 */
export async function GET(request: Request) {
  try {
    await enforceRateLimit(request, "api:genres", { limit: 120, windowMs: 60_000 });
    parseSearchParams(request, querySchema);
    const genres = await listGenres(true);
    return ok(genres);
  } catch (err) {
    return handleApiError(err);
  }
}
