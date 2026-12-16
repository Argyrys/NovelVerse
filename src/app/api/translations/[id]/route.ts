import { ApiError, handleApiError, ok } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { prisma } from "@/server/db/prisma";
import { getTranslationDetail } from "@/modules/translations/queries";

type Params = { params: Promise<{ id: string }> };

/**
 * GET /api/translations/:id
 * Project detail (stats, glossary, permissions) for viewers with access.
 */
export async function GET(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:translations", { limit: 120, windowMs: 60_000 });
    const { id } = await params;
    const user = await requireUser();
    return ok(await getTranslationDetail(id, user));
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * DELETE /api/translations/:id
 * Remove a project (creator/owner/reviewer). Refused while any chapter
 * translation is published so live editions never disappear silently.
 */
export async function DELETE(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:translations", { limit: 30, windowMs: 60_000 });

    const { id } = await params;
    const user = await requireUser();
    const detail = await getTranslationDetail(id, user);

    if (!detail.permissions.canDelete) {
      throw ApiError.forbidden("Only the creator, the owning author or a reviewer can delete this translation.");
    }

    const published = await prisma.chapterTranslation.count({
      where: { translationId: id, status: "PUBLISHED" },
    });
    if (published > 0) {
      throw ApiError.conflict("Unpublish every chapter before deleting this translation.");
    }

    await prisma.translation.delete({ where: { id } });
    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
