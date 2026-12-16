import { handleApiError, ok } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { getChapterForReading } from "@/modules/chapters/queries";
import { getCurrentUser } from "@/modules/auth/session";

type Params = { params: Promise<{ id: string }> };

/**
 * GET /api/chapters/:id
 * Full chapter payload for the reader (content included).
 */
export async function GET(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:chapters", { limit: 240, windowMs: 60_000 });

    const { id } = await params;
    const user = await getCurrentUser();

    const chapter = await getChapterForReading(
      id,
      user ? { id: user.id, role: user.role, authorId: user.authorId } : null,
    );

    return ok(chapter);
  } catch (err) {
    return handleApiError(err);
  }
}
