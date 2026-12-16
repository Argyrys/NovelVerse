import { ApiError, handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { canModerate } from "@/modules/community/permissions";
import { reportCreateSchema } from "@/modules/community/schema";
import { createReport } from "@/modules/community/queries";

/**
 * POST /api/reports — flag content for the moderation queue.
 * One open report per reporter + target; reporting requires an account so
 * abuse of the queue itself is attributable.
 */
export async function POST(request: Request) {
  try {
    await enforceRateLimit(request, "api:reports", { limit: 10, windowMs: 60_000 });
    const user = await requireUser();
    if (canModerate(user)) {
      throw ApiError.badRequest("Moderators handle reports directly — there is nothing to flag.");
    }
    const input = await parseBody(request, reportCreateSchema);
    return ok(await createReport(user, input));
  } catch (err) {
    return handleApiError(err);
  }
}
