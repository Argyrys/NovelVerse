import { handleApiError, ok } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { listTranslationChapters } from "@/modules/translations/queries";

type Params = { params: Promise<{ id: string }> };

/**
 * GET /api/translations/:id/chapters
 * Every chapter of the novel paired with its translation row (or null),
 * used by the project workspace table.
 */
export async function GET(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:translations", { limit: 120, windowMs: 60_000 });
    const { id } = await params;
    const user = await requireUser();
    return ok(await listTranslationChapters(id, user));
  } catch (err) {
    return handleApiError(err);
  }
}
