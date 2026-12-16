import { ApiError, handleApiError, ok } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { prisma } from "@/server/db/prisma";
import { z } from "zod";

type Params = { params: Promise<{ id: string }> };

const uuidSchema = z.string().uuid();

/** Accepts a UUID or a slug, matching GET /api/novels/:id. */
function novelIdWhere(id: string) {
  return { ...(uuidSchema.safeParse(id).success ? { id } : { slug: id }), deletedAt: null } as const;
}

/**
 * POST   /api/novels/:id/bookmark — add a bookmark
 * DELETE /api/novels/:id/bookmark — remove a bookmark
 */
export async function POST(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:bookmark", { limit: 60, windowMs: 60_000 });
    const user = await requireUser();
    const { id } = await params;

    const novel = await prisma.novel.findFirst({
      where: { ...novelIdWhere(id), visibility: "PUBLIC" },
      select: { id: true },
    });
    if (!novel) throw ApiError.notFound("Novel not found.");

    const [, count] = await prisma.$transaction([
      prisma.bookmark.upsert({
        where: { userId_novelId: { userId: user.id, novelId: novel.id } },
        create: { userId: user.id, novelId: novel.id },
        update: {},
      }),
      prisma.bookmark.count({ where: { novelId: novel.id } }),
    ]);

    await prisma.novel.update({ where: { id: novel.id }, data: { bookmarkCount: count } });

    return ok({ bookmarked: true, bookmarkCount: count });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function DELETE(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:bookmark", { limit: 60, windowMs: 60_000 });
    const user = await requireUser();
    const { id } = await params;

    const novel = await prisma.novel.findFirst({ where: novelIdWhere(id), select: { id: true } });
    if (!novel) throw ApiError.notFound("Novel not found.");

    const [, count] = await prisma.$transaction([
      prisma.bookmark.deleteMany({ where: { userId: user.id, novelId: novel.id } }),
      prisma.bookmark.count({ where: { novelId: novel.id } }),
    ]);

    await prisma.novel.update({ where: { id: novel.id }, data: { bookmarkCount: count } });

    return ok({ bookmarked: false, bookmarkCount: count });
  } catch (err) {
    return handleApiError(err);
  }
}
