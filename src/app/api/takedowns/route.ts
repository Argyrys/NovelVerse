import { handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { takedownCreateSchema } from "@/modules/admin/schema";
import { createTakedownRequest } from "@/modules/admin/queries";

/**
 * POST /api/takedowns — public copyright takedown intake.
 *
 * No account required (rightsholders are often external), but heavily rate
 * limited and fully audited. The request lands in the admin queue as
 * RECEIVED; nothing is auto-removed.
 */
export async function POST(request: Request) {
  try {
    await enforceRateLimit(request, "api:takedowns", { limit: 10, windowMs: 60 * 60_000 });
    const input = await parseBody(request, takedownCreateSchema);
    const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
    return ok(await createTakedownRequest(input, ip), { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
