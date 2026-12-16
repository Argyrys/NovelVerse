import { handleApiError, ok } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { markAllNotificationsRead } from "@/modules/notifications/queries";

/** POST /api/notifications/read-all — clear the unread badge. */
export async function POST(request: Request) {
  try {
    await enforceRateLimit(request, "api:notifications:read-all", { limit: 30, windowMs: 60_000 });
    const user = await requireUser();
    return ok({ updated: await markAllNotificationsRead(user.id) });
  } catch (err) {
    return handleApiError(err);
  }
}
