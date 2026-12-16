import { ApiError, handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { prisma } from "@/server/db/prisma";
import { findNovelByIdOrSlug, isNovelOwner, applyChapterStatus, recomputeNovelStats } from "@/modules/novels/authoring";
import { chapterUpdateSchema } from "@/modules/novels/schema";
import { countWordsFromHtml, normalizeRichText } from "@/modules/novels/content";

type Params = { params: Promise<{ id: string; chapterId: string }> };

/**
 * PATCH /api/novels/:id/chapters/:chapterId
 * Update a chapter of an owned novel (title, content, status, scheduledAt).
 */
export async function PATCH(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:novels:chapters", { limit: 60, windowMs: 60_000 });

    const { id, chapterId } = await params;
    const user = await requireUser();
    const input = await parseBody(request, chapterUpdateSchema);

    const novel = await findNovelByIdOrSlug(id);
    if (!novel) throw ApiError.notFound("Novel not found.");
    if (!isNovelOwner(user, novel)) {
      throw ApiError.forbidden("Only the owning author can modify this novel.");
    }

    const chapter = await prisma.chapter.findFirst({
      where: { id: chapterId, novelId: novel.id, deletedAt: null },
    });
    if (!chapter) throw ApiError.notFound("Chapter not found.");

    const data: Record<string, unknown> = {};
    if (input.title !== undefined) data.title = input.title;
    if (input.content !== undefined) {
      const content = normalizeRichText(input.content);
      data.content = content;
      data.wordCount = countWordsFromHtml(content);
    }
    if (input.status !== undefined) {
      applyChapterStatus(chapter, input.status);
      data.status = input.status;
      data.publishedAt = chapter.publishedAt;
      data.scheduledAt = input.status === "SCHEDULED" ? input.scheduledAt ?? null : null;
    }
    if (input.scheduledAt !== undefined) {
      data.scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : null;
    }

    if (Object.keys(data).length === 0) throw ApiError.badRequest("At least one field is required.");

    const updated = await prisma.chapter.update({ where: { id: chapter.id }, data });
    await recomputeNovelStats(novel.id);
    return ok(updated);
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * DELETE /api/novels/:id/chapters/:chapterId
 * Soft-delete a chapter of an owned novel.
 */
export async function DELETE(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:novels:chapters", { limit: 30, windowMs: 60_000 });

    const { id, chapterId } = await params;
    const user = await requireUser();

    const novel = await findNovelByIdOrSlug(id);
    if (!novel) throw ApiError.notFound("Novel not found.");
    if (!isNovelOwner(user, novel)) {
      throw ApiError.forbidden("Only the owning author can modify this novel.");
    }

    const chapter = await prisma.chapter.findFirst({
      where: { id: chapterId, novelId: novel.id, deletedAt: null },
    });
    if (!chapter) throw ApiError.notFound("Chapter not found.");

    await prisma.chapter.update({ where: { id: chapter.id }, data: { deletedAt: new Date() } });
    await recomputeNovelStats(novel.id);
    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
