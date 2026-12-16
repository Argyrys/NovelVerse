import type { UserRole } from "@prisma/client";
import { ApiError, handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requirePermission } from "@/modules/auth/session";
import { rolePermissionsUpdateSchema } from "@/modules/admin/schema";
import { setRolePermissions } from "@/modules/admin/queries";

type Params = { params: Promise<{ role: string }> };

/** PUT /api/admin/roles/:role — replace a role's persisted permission grants. */
export async function PUT(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:admin:roles:update", { limit: 30, windowMs: 60_000 });
    const actor = await requirePermission("user:manage");
    const { role } = await params;
    if (!["READER", "AUTHOR", "TRANSLATOR", "MODERATOR", "ADMIN"].includes(role)) {
      throw ApiError.badRequest("Unknown role.");
    }
    const input = await parseBody(request, rolePermissionsUpdateSchema);
    return ok(await setRolePermissions(actor, role as UserRole, input));
  } catch (err) {
    return handleApiError(err);
  }
}
