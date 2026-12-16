import { ApiError, handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { getChapterList } from "@/modules/novels/queries";
import { chapterListQuerySchema, chapterCreateSchema } from "@/modules/novels/schema";
import { getCurrentUser, requireUser } from "@/modules/auth/session";
import { prisma } from "@/server/db/prisma";
import { z } from "zod";
import { findNovelByIdOrSlug, isNovelOwner, uniqueChapterSlug, recomputeNovelStats } from "@/modules/novels/authoring";
import { countWordsFromHtml, normalizeRichText } from "@/modules/novels/content";

type Params = { params: Promise<{ id: string }> };

const uuidSchema = z.string().uuid();

/**
 * GET /api/novels/:id/chapters
 * Paginated chapter listing. Owners and staff additionally see
 * draft/scheduled chapters.
 */
export async function GET(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:novels:chapters", { limit: 240, windowMs: 60_000 });

    const { id } = await params;
    const query = chapterListQuerySchema.parse(Object.fromEntries(new URL(request.url).searchParams));
    const user = await getCurrentUser();

    // Accept a UUID or a slug, matching GET /api/novels/:id.
    const novel = await prisma.novel.findFirst({
      where: {
        ...(uuidSchema.safeParse(id).success ? { id } : { slug: id }),
        deletedAt: null,
      },
      select: { id: true, ownerId: true, visibility: true },
    });
    if (!novel) throw ApiError.notFound("Novel not found.");

    const isStaff = user?.role === "ADMIN" || user?.role === "MODERATOR";
    const isOwner = !!user && (user.id === novel.ownerId || user.authorId === novel.ownerId);
    const includeUnpublished = isStaff || isOwner;

    if (novel.visibility !== "PUBLIC" && !includeUnpublished) {
      throw ApiError.notFound("Novel not found.");
    }

    const result = await getChapterList(novel.id, {
      page: query.page,
      pageSize: query.pageSize,
      includeUnpublished,
      ownerId: user?.authorId ?? user?.id,
    });

    return ok(result);
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * POST /api/novels/:id/chapters
 * Create a chapter for an owned novel. The chapter number defaults to
 * max(number) + 1.
 */
export async function POST(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:novels:chapters", { limit: 60, windowMs: 60_000 });

    const { id } = await params;
    const user = await requireUser();
    const input = await parseBody(request, chapterCreateSchema);

    const novel = await findNovelByIdOrSlug(id);
    if (!novel) throw ApiError.notFound("Novel not found.");
    if (!isNovelOwner(user, novel)) {
      throw ApiError.forbidden("Only the owning author can modify this novel.");
    }

    let number = input.number;
    if (number === undefined) {
      const last = await prisma.chapter.findFirst({
        where: { novelId: novel.id, deletedAt: null },
        orderBy: { number: "desc" },
        select: { number: true },
      });
      number = (last?.number ?? 0) + 1;
    }

    const clash = await prisma.chapter.findFirst({
      where: { novelId: novel.id, number },
      select: { id: true },
    });
    if (clash) throw ApiError.conflict("A chapter with that number already exists.");

    const status = input.status ?? "DRAFT";
    const slug = await uniqueChapterSlug(input.title);
    const content = input.content !== undefined ? normalizeRichText(input.content) : "";
    const chapter = await prisma.chapter.create({
      data: {
        novelId: novel.id,
        number,
        title: input.title,
        slug,
        content,
        wordCount: content ? countWordsFromHtml(content) : 0,
        status,
        createdById: user.id,
        scheduledAt: status === "SCHEDULED" && input.scheduledAt ? new Date(input.scheduledAt) : null,
        publishedAt: status === "PUBLISHED" ? new Date() : null,
      },
    });

    await recomputeNovelStats(novel.id);

    return ok(chapter);
  } catch (err) {
    return handleApiError(err);
  }
}
