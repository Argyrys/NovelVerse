import { handleApiError, ok, parseSearchParams } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { notificationListQuerySchema } from "@/modules/notifications/schema";
import { listNotifications } from "@/modules/notifications/queries";

/** GET /api/notifications — the caller's notification feed. */
export async function GET(request: Request) {
  try {
    await enforceRateLimit(request, "api:notifications", { limit: 120, windowMs: 60_000 });
    const user = await requireUser();
    const query = parseSearchParams(request, notificationListQuerySchema);
    return ok(await listNotifications(user.id, query));
  } catch (err) {
    return handleApiError(err);
  }
}
