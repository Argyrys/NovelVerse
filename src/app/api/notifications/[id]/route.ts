import { handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { notificationUpdateSchema } from "@/modules/notifications/schema";
import { markNotificationRead } from "@/modules/notifications/queries";

type Params = { params: Promise<{ id: string }> };

/** PATCH /api/notifications/:id — mark one notification read/unread. */
export async function PATCH(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:notifications:item", { limit: 120, windowMs: 60_000 });
    const user = await requireUser();
    const { id } = await params;
    const input = await parseBody(request, notificationUpdateSchema);
    return ok(await markNotificationRead(user.id, id, input.read));
  } catch (err) {
    return handleApiError(err);
  }
}
