import { z } from "zod";
import { handleApiError, ok, parseSearchParams } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requirePermission } from "@/modules/auth/session";
import { listTakedowns } from "@/modules/admin/queries";

const querySchema = z.object({
  status: z.enum(["RECEIVED", "UNDER_REVIEW", "ACTIONED", "REJECTED", "WITHDRAWN"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

/** GET /api/admin/takedowns — the copyright takedown queue. */
export async function GET(request: Request) {
  try {
    await enforceRateLimit(request, "api:admin:takedowns", { limit: 60, windowMs: 60_000 });
    await requirePermission("takedown:handle");
    const query = parseSearchParams(request, querySchema);
    return ok(await listTakedowns(query));
  } catch (err) {
    return handleApiError(err);
  }
}
