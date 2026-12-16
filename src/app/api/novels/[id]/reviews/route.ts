import { handleApiError, ok, parseBody, parseSearchParams } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { getCurrentUser, requireUser } from "@/modules/auth/session";
import { commentListQuerySchema, reviewUpsertSchema } from "@/modules/community/schema";
import {
  deleteOwnReview,
  listReviews,
  upsertReview,
} from "@/modules/community/queries";

type Params = { params: Promise<{ id: string }> };

/**
 * GET /api/novels/:id/reviews — paginated reviews, newest first.
 * The caller's own hidden review is included (flagged) for its author;
 * moderators see hidden reviews.
 */
export async function GET(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:reviews", { limit: 120, windowMs: 60_000 });
    const { id } = await params;
    const user = await getCurrentUser();
    const query = parseSearchParams(request, commentListQuerySchema);
    return ok(await listReviews(id, query, user));
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * POST /api/novels/:id/reviews — create or update the caller's review.
 * Unique per novel + user; blocked for the novel's own author.
 */
export async function POST(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:reviews:write", { limit: 20, windowMs: 60_000 });
    const { id } = await params;
    const user = await requireUser();
    const input = await parseBody(request, reviewUpsertSchema);
    return ok(await upsertReview(id, user, input));
  } catch (err) {
    return handleApiError(err);
  }
}

/** DELETE /api/novels/:id/reviews — remove the caller's own review. */
export async function DELETE(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:reviews:write", { limit: 20, windowMs: 60_000 });
    const { id } = await params;
    const user = await requireUser();
    await deleteOwnReview(id, user);
    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
