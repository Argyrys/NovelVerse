import { ApiError, handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { canHandleReports } from "@/modules/community/permissions";
import { reportStatusActionSchema } from "@/modules/moderation/schema";
import { updateReportStatus } from "@/modules/moderation/queries";

type Params = { params: Promise<{ id: string }> };

/**
 * POST /api/moderation/reports/:id — move a report through the queue
 * (start → resolve/dismiss, reopen brings it back). Closing a report
 * notifies the reporter.
 */
export async function POST(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:moderation", { limit: 60, windowMs: 60_000 });
    const { id } = await params;
    const user = await requireUser();
    if (!canHandleReports(user)) {
      throw ApiError.forbidden("Only moderators and admins handle reports.");
    }
    const input = await parseBody(request, reportStatusActionSchema);
    return ok(await updateReportStatus(id, user, input));
  } catch (err) {
    return handleApiError(err);
  }
}
