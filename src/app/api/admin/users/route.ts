import { handleApiError, ok, parseSearchParams } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requirePermission } from "@/modules/auth/session";
import { adminUserListQuerySchema } from "@/modules/admin/schema";
import { listUsers } from "@/modules/admin/queries";

/** GET /api/admin/users — searchable user directory (admin panel). */
export async function GET(request: Request) {
  try {
    await enforceRateLimit(request, "api:admin:users", { limit: 60, windowMs: 60_000 });
    await requirePermission("user:manage");
    const query = parseSearchParams(request, adminUserListQuerySchema);
    return ok(await listUsers(query));
  } catch (err) {
    return handleApiError(err);
  }
}
