import { ApiError, handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { prisma } from "@/server/db/prisma";
import { countWordsFromHtml, normalizeRichText } from "@/modules/novels/content";
import { chapterTranslationSaveSchema } from "@/modules/translations/schema";
import {
  getTranslationDetail,
  getTranslationWorkspace,
  recomputeTranslationStatus,
} from "@/modules/translations/queries";
import { nextChapterTranslationStatus } from "@/modules/translations/workflow";

type Params = { params: Promise<{ id: string; chapterId: string }> };

/**
 * GET /api/translations/:id/chapters/:chapterId
 * Editor payload: source chapter, existing translation, review history.
 */
export async function GET(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:translations", { limit: 120, windowMs: 60_000 });
    const { id, chapterId } = await params;
    const user = await requireUser();
    return ok(await getTranslationWorkspace(id, chapterId, user));
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * PUT /api/translations/:id/chapters/:chapterId
 * Save a draft translation (creates the row on first save). Content edits are
 * only allowed while the row is editable — approved/published rows must be
 * reopened first (409 otherwise).
 */
export async function PUT(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:translations:save", { limit: 60, windowMs: 60_000 });

    const { id, chapterId } = await params;
    const user = await requireUser();
    const input = await parseBody(request, chapterTranslationSaveSchema);

    const detail = await getTranslationDetail(id, user);
    if (!detail.permissions.canEdit) {
      throw ApiError.forbidden("You cannot edit this translation.");
    }

    const workspace = await getTranslationWorkspace(id, chapterId, user);
    const existing = workspace.chapterTranslation;

    // Throws 409 when the current status does not allow editing.
    const status = nextChapterTranslationStatus(existing?.status ?? null, "save");

    const data: Record<string, unknown> = { status };
    if (input.title !== undefined) data.title = input.title;
    if (input.content !== undefined) {
      data.content = normalizeRichText(input.content);
      data.wordCount = countWordsFromHtml(data.content as string);
      if (existing) data.version = { increment: 1 };
    }

    const row = existing
      ? await prisma.chapterTranslation.update({ where: { id: existing.id }, data })
      : await prisma.chapterTranslation.create({
          data: {
            chapterId,
            translationId: id,
            language: detail.targetLanguage,
            createdById: user.id,
            title: input.title ?? workspace.chapter.title,
            content: (data.content as string | undefined) ?? "",
            wordCount: (data.wordCount as number | undefined) ?? 0,
            status,
          },
        });

    await recomputeTranslationStatus(id);
    return ok(row);
  } catch (err) {
    return handleApiError(err);
  }
}
