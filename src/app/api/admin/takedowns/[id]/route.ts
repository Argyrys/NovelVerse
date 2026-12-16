import { handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requirePermission } from "@/modules/auth/session";
import { takedownResolveSchema } from "@/modules/admin/schema";
import { resolveTakedown } from "@/modules/admin/queries";

type Params = { params: Promise<{ id: string }> };

/** POST /api/admin/takedowns/:id — start, decide on or reopen a request. */
export async function POST(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:admin:takedowns:resolve", { limit: 30, windowMs: 60_000 });
    const actor = await requirePermission("takedown:handle");
    const { id } = await params;
    const input = await parseBody(request, takedownResolveSchema);
    return ok(await resolveTakedown(actor, id, input));
  } catch (err) {
    return handleApiError(err);
  }
}
