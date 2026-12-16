import { ApiError, handleApiError, ok, parseBody, parseSearchParams } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { prisma } from "@/server/db/prisma";
import { findNovelByIdOrSlug } from "@/modules/novels/authoring";
import { translationCreateSchema, translationListQuerySchema } from "@/modules/translations/schema";
import { translationAccess } from "@/modules/translations/permissions";
import { listTranslations } from "@/modules/translations/queries";
import { languageLabel } from "@/modules/translations/languages";

/**
 * GET /api/translations
 * Translation projects visible to the signed-in viewer (creator, novel owner
 * or reviewer), with filters for the workspace list.
 */
export async function GET(request: Request) {
  try {
    await enforceRateLimit(request, "api:translations", { limit: 120, windowMs: 60_000 });
    const user = await requireUser();
    const query = parseSearchParams(request, translationListQuerySchema);
    return ok(await listTranslations(query, user));
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * POST /api/translations
 * Start a translation project for a novel. Requires `translation:submit`
 * (TRANSLATOR/ADMIN) or ownership of the novel.
 */
export async function POST(request: Request) {
  try {
    await enforceRateLimit(request, "api:translations", { limit: 30, windowMs: 60_000 });

    const user = await requireUser();
    const input = await parseBody(request, translationCreateSchema);

    const novel = await findNovelByIdOrSlug(input.novelId);
    if (!novel) throw ApiError.notFound("Novel not found.");

    const access = translationAccess(user, novel, null);
    if (!access.canCreate) {
      throw ApiError.forbidden(
        "Only translators, admins or the owning author can start a translation.",
      );
    }
    if (novel.origin === "EXTERNAL_REFERENCE") {
      throw ApiError.badRequest(
        "External reference novels store metadata and a source link only — there is no chapter text to translate.",
      );
    }

    const publishedChapters = await prisma.chapter.count({
      where: { novelId: novel.id, deletedAt: null, status: "PUBLISHED" },
    });
    if (publishedChapters === 0) {
      throw ApiError.badRequest("This novel has no published chapters yet.");
    }

    const targetLanguage = input.targetLanguage.toLowerCase();
    const sourceLanguage = input.sourceLanguage.toLowerCase();

    const existing = await prisma.translation.findFirst({
      where: { novelId: novel.id, targetLanguage },
      select: { id: true },
    });
    if (existing) {
      throw ApiError.conflict("A translation to that language already exists for this novel.");
    }

    const translation = await prisma.translation.create({
      data: {
        novelId: novel.id,
        title: input.title ?? `${languageLabel(targetLanguage)} translation`,
        sourceLanguage,
        targetLanguage,
        type: input.type,
        status: "DRAFT",
        createdById: user.id,
      },
    });

    return ok(translation);
  } catch (err) {
    return handleApiError(err);
  }
}
