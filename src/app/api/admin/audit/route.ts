import { z } from "zod";
import { handleApiError, ok, parseSearchParams } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requirePermission } from "@/modules/auth/session";
import { listAuditLogs } from "@/modules/admin/queries";

const querySchema = z.object({
  action: z.string().trim().max(64).optional(),
  targetType: z.string().trim().max(32).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

/** GET /api/admin/audit — the immutable audit trail. */
export async function GET(request: Request) {
  try {
    await enforceRateLimit(request, "api:admin:audit", { limit: 60, windowMs: 60_000 });
    await requirePermission("audit:view");
    const query = parseSearchParams(request, querySchema);
    return ok(await listAuditLogs(query));
  } catch (err) {
    return handleApiError(err);
  }
}
