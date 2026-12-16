import type { Prisma } from "@prisma/client";
import { ApiError, handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { prisma } from "@/server/db/prisma";
import { glossaryUpsertSchema } from "@/modules/translations/schema";
import { getTranslationDetail } from "@/modules/translations/queries";

type Params = { params: Promise<{ id: string }> };

/**
 * GET /api/translations/:id/glossary
 * The project glossary (null when none has been created yet).
 */
export async function GET(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:translations", { limit: 120, windowMs: 60_000 });
    const { id } = await params;
    const user = await requireUser();
    const detail = await getTranslationDetail(id, user);
    return ok(detail.glossary);
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * PUT /api/translations/:id/glossary
 * Replace the glossary entries (editors only). Entries are stored as a JSON
 * document of { source, target, note } pairs used by every translator on the
 * project for consistent terminology.
 */
export async function PUT(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:translations:glossary", { limit: 60, windowMs: 60_000 });

    const { id } = await params;
    const user = await requireUser();
    const input = await parseBody(request, glossaryUpsertSchema);

    const detail = await getTranslationDetail(id, user);
    if (!detail.permissions.canEdit) {
      throw ApiError.forbidden("You cannot edit this translation's glossary.");
    }

    const entries = input.entries.map((entry) =>
      entry.note ? { source: entry.source, target: entry.target, note: entry.note } : { source: entry.source, target: entry.target },
    ) as Prisma.InputJsonValue;

    const existing = await prisma.translationGlossary.findFirst({
      where: { translationId: id },
      select: { id: true, name: true },
    });

    const glossary = existing
      ? await prisma.translationGlossary.update({
          where: { id: existing.id },
          data: { name: input.name ?? existing.name, entries },
        })
      : await prisma.translationGlossary.create({
          data: {
            translationId: id,
            name: input.name ?? "Project glossary",
            entries,
            createdById: user.id,
          },
        });

    return ok({ id: glossary.id, name: glossary.name, entries: input.entries });
  } catch (err) {
    return handleApiError(err);
  }
}
