import { ApiError, handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { canModerate } from "@/modules/community/permissions";
import { moderationActionSchema } from "@/modules/moderation/schema";
import { applyModerationAction } from "@/modules/moderation/queries";

/**
 * POST /api/moderation/actions — hide/delete/restore a review or comment, or
 * warn a user. Every call writes a ModerationAction and an AuditLog entry.
 */
export async function POST(request: Request) {
  try {
    await enforceRateLimit(request, "api:moderation", { limit: 60, windowMs: 60_000 });
    const user = await requireUser();
    if (!canModerate(user)) {
      throw ApiError.forbidden("Only moderators and admins can take moderation actions.");
    }
    const input = await parseBody(request, moderationActionSchema);
    return ok(await applyModerationAction(user, input));
  } catch (err) {
    return handleApiError(err);
  }
}
