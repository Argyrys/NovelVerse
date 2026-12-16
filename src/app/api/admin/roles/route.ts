import { handleApiError, ok } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requirePermission } from "@/modules/auth/session";
import { getRoleMatrix } from "@/modules/admin/queries";

/** GET /api/admin/roles — the permission matrix (defaults + persisted grants). */
export async function GET(request: Request) {
  try {
    await enforceRateLimit(request, "api:admin:roles", { limit: 60, windowMs: 60_000 });
    await requirePermission("user:manage");
    return ok(await getRoleMatrix());
  } catch (err) {
    return handleApiError(err);
  }
}
