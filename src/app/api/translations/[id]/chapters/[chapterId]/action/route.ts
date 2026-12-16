import { ApiError, handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { prisma } from "@/server/db/prisma";
import { translationActionSchema } from "@/modules/translations/schema";
import {
  getTranslationDetail,
  getTranslationWorkspace,
  recomputeTranslationStatus,
} from "@/modules/translations/queries";
import { nextChapterTranslationStatus } from "@/modules/translations/workflow";

type Params = { params: Promise<{ id: string; chapterId: string }> };

const REVIEW_ACTIONS = new Set(["approve", "reject", "publish", "unpublish", "reopen"]);

/**
 * POST /api/translations/:id/chapters/:chapterId/action
 * Workflow moves: submit/withdraw (editors) and approve/reject/publish/
 * unpublish/reopen (reviewers or the owning author). Approve/reject append a
 * TranslationReview record; every move recomputes the project status.
 */
export async function POST(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:translations:action", { limit: 60, windowMs: 60_000 });

    const { id, chapterId } = await params;
    const user = await requireUser();
    const input = await parseBody(request, translationActionSchema);

    const detail = await getTranslationDetail(id, user);
    const needsReview = REVIEW_ACTIONS.has(input.action);
    if (needsReview && !detail.permissions.canReview) {
      throw ApiError.forbidden("Only a reviewer or the owning author can perform this action.");
    }
    if (!needsReview && !detail.permissions.canEdit) {
      throw ApiError.forbidden("You cannot modify this translation.");
    }

    const workspace = await getTranslationWorkspace(id, chapterId, user);
    const row = workspace.chapterTranslation;
    if (!row) {
      throw ApiError.conflict("Save the translation draft before moving it through the workflow.");
    }
    if (input.action === "submit" && !row.content.trim()) {
      throw ApiError.conflict("Add translated content before submitting.");
    }

    // Throws 409 when the transition is not allowed from the current status.
    const status = nextChapterTranslationStatus(row.status, input.action);

    const updated = await prisma.chapterTranslation.update({
      where: { id: row.id },
      data: {
        status,
        ...(input.action === "approve" || input.action === "reject"
          ? { reviewedById: user.id }
          : {}),
      },
    });

    let review = null;
    if (input.action === "approve" || input.action === "reject") {
      review = await prisma.translationReview.create({
        data: {
          chapterTranslationId: row.id,
          reviewerId: user.id,
          status,
          comment: input.comment ?? null,
          score: input.score ?? null,
        },
      });
    }

    await recomputeTranslationStatus(id);
    return ok({ chapterTranslation: updated, review });
  } catch (err) {
    return handleApiError(err);
  }
}
