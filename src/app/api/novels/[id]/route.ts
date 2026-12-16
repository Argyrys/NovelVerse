import { ApiError, handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { getNovelBySlug } from "@/modules/novels/queries";
import { getCurrentUser, requireUser } from "@/modules/auth/session";
import { prisma } from "@/server/db/prisma";
import { z } from "zod";
import { findNovelByIdOrSlug, isNovelOwner, applyNovelStatus } from "@/modules/novels/authoring";
import { novelUpdateSchema } from "@/modules/novels/schema";
import { enqueueNovelSync } from "@/server/queues/search-sync";

type Params = { params: Promise<{ id: string }> };

const uuidSchema = z.string().uuid();

/** Staff roles may see unpublished novels through the detail endpoint. */
function isStaff(user: Awaited<ReturnType<typeof getCurrentUser>>) {
  return !!user && (user.role === "ADMIN" || user.role === "MODERATOR");
}

/**
 * GET /api/novels/:id
 * Accepts a UUID or a slug.
 */
export async function GET(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:novels:detail", { limit: 240, windowMs: 60_000 });

    const { id } = await params;
    const user = await getCurrentUser();

    if (uuidSchema.safeParse(id).success) {
      const novel = await prisma.novel.findFirst({
        where: { id, deletedAt: null, ...(isStaff(user) ? {} : { visibility: "PUBLIC", status: { not: "DRAFT" } }) },
        select: { slug: true },
      });
      if (!novel) throw ApiError.notFound("Novel not found.");
      const detail = await getNovelBySlug(novel.slug, { viewerId: user?.id, includeUnpublished: isStaff(user) });
      if (!detail) throw ApiError.notFound("Novel not found.");
      return ok(detail);
    }

    const detail = await getNovelBySlug(id, { viewerId: user?.id, includeUnpublished: isStaff(user) });
    if (!detail) throw ApiError.notFound("Novel not found.");
    return ok(detail);
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * PATCH /api/novels/:id
 * Update a novel. Only the owning author may modify it.
 */
export async function PATCH(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:novels:detail", { limit: 60, windowMs: 60_000 });

    const { id } = await params;
    const user = await requireUser();
    const input = await parseBody(request, novelUpdateSchema);

    const novel = await findNovelByIdOrSlug(id);
    if (!novel) throw ApiError.notFound("Novel not found.");
    if (!isNovelOwner(user, novel)) {
      throw ApiError.forbidden("Only the owning author can modify this novel.");
    }

    const data: Record<string, unknown> = {};
    if (input.title !== undefined) data.title = input.title;
    if (input.altTitle !== undefined) data.altTitle = input.altTitle;
    if (input.description !== undefined) data.description = input.description;
    if (input.coverUrl !== undefined) data.coverUrl = input.coverUrl;
    if (input.language !== undefined) data.language = input.language;
    if (input.isAdult !== undefined) data.isAdult = input.isAdult;
    if (input.origin !== undefined) data.origin = input.origin;

    if (input.status !== undefined) {
      applyNovelStatus(novel, input.status);
      data.status = input.status;
    }
    if (input.visibility !== undefined) data.visibility = input.visibility;

    const updated = await prisma.novel.update({ where: { id: novel.id }, data });

    // Queue an index sync for every update: `syncNovel` upserts when the
    // novel is public/non-draft and removes the document otherwise, so
    // visibility downgrades no longer leave a stale entry behind.
    void enqueueNovelSync(updated.id).catch(() => undefined);

    return ok(updated);
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * DELETE /api/novels/:id
 * Soft-delete a novel (only the owning author may delete it).
 */
export async function DELETE(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:novels:detail", { limit: 30, windowMs: 60_000 });

    const { id } = await params;
    const user = await requireUser();

    const novel = await findNovelByIdOrSlug(id);
    if (!novel) throw ApiError.notFound("Novel not found.");
    if (!isNovelOwner(user, novel)) {
      throw ApiError.forbidden("Only the owning author can modify this novel.");
    }

    await prisma.novel.update({ where: { id: novel.id }, data: { deletedAt: new Date() } });

    // Drop the soft-deleted novel from the search index (queued).
    void enqueueNovelSync(novel.id).catch(() => undefined);

    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
