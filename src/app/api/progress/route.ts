import { ApiError, handleApiError, ok, parseBody, parseSearchParams } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { prisma } from "@/server/db/prisma";
import { progressInputSchema, progressQuerySchema } from "@/modules/progress/schema";
import { getReadingProgress, listReadingProgress } from "@/modules/progress/queries";

/**
 * POST /api/progress
 * Upserts cross-device reading progress for the signed-in user.
 */
export async function POST(request: Request) {
  try {
    await enforceRateLimit(request, "api:progress", { limit: 120, windowMs: 60_000 });
    const user = await requireUser();
    const input = await parseBody(request, progressInputSchema);

    const chapter = await prisma.chapter.findFirst({
      where: { id: input.chapterId, novelId: input.novelId, deletedAt: null },
      select: { id: true },
    });
    if (!chapter) throw ApiError.notFound("Chapter not found.");

    const progress = await prisma.readingProgress.upsert({
      where: { userId_novelId: { userId: user.id, novelId: input.novelId } },
      create: {
        userId: user.id,
        novelId: input.novelId,
        chapterId: input.chapterId,
        percentage: input.percentage,
        position: input.position,
        completed: input.completed,
      },
      update: {
        chapterId: input.chapterId,
        percentage: input.percentage,
        position: input.position,
        completed: input.completed,
      },
    });

    return ok({ progress });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * GET /api/progress[?novelId=…]
 * Returns the signed-in user's saved progress — a single row when
 * `novelId` is given, otherwise the most recent rows across novels.
 */
export async function GET(request: Request) {
  try {
    await enforceRateLimit(request, "api:progress:read", { limit: 240, windowMs: 60_000 });
    const user = await requireUser();
    const { novelId } = parseSearchParams(request, progressQuerySchema);

    if (novelId) {
      return ok({ progress: await getReadingProgress(user.id, novelId) });
    }
    return ok({ items: await listReadingProgress(user.id) });
  } catch (err) {
    return handleApiError(err);
  }
}
