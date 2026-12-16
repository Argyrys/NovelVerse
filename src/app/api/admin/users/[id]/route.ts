import { handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requirePermission } from "@/modules/auth/session";
import { adminUserUpdateSchema } from "@/modules/admin/schema";
import { updateUserByAdmin } from "@/modules/admin/queries";

type Params = { params: Promise<{ id: string }> };

/** PATCH /api/admin/users/:id — change a user's role and/or status. */
export async function PATCH(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:admin:users:update", { limit: 30, windowMs: 60_000 });
    const actor = await requirePermission("user:manage");
    const { id } = await params;
    const input = await parseBody(request, adminUserUpdateSchema);
    return ok(await updateUserByAdmin(actor, id, input));
  } catch (err) {
    return handleApiError(err);
  }
}
