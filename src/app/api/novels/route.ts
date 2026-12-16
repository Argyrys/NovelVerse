import { handleApiError, ok, parseBody, parseSearchParams } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { listNovels } from "@/modules/novels/queries";
import { novelListQuerySchema, novelCreateSchema } from "@/modules/novels/schema";
import { getCurrentUser, requireUser } from "@/modules/auth/session";
import { prisma } from "@/server/db/prisma";
import { ensureAuthorProfile, uniqueNovelSlug } from "@/modules/novels/authoring";
import { enqueueNovelSync } from "@/server/queues/search-sync";

/**
 * GET /api/novels
 * Catalog listing with filtering, sorting and pagination.
 */
export async function GET(request: Request) {
  try {
    await enforceRateLimit(request, "api:novels", { limit: 120, windowMs: 60_000 });

    const query = parseSearchParams(request, novelListQuerySchema);
    const user = await getCurrentUser();

    const result = await listNovels(
      {
        q: query.q,
        genre: query.genre,
        tag: query.tag,
        status: query.status,
        origin: query.origin,
        language: query.language,
        sort: query.sort,
        page: query.page,
        pageSize: query.pageSize,
        // Guests/readers only ever see published public novels.
        includeUnpublished: false,
      },
      { viewerId: user?.id, viewerRole: user?.role },
    );

    return ok(result);
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * POST /api/novels
 * Create a novel. The caller becomes its owning author (an Author profile
 * is created on demand) and a draft is hidden from the public catalog.
 */
export async function POST(request: Request) {
  try {
    await enforceRateLimit(request, "api:novels", { limit: 30, windowMs: 60_000 });

    const user = await requireUser();
    const input = await parseBody(request, novelCreateSchema);

    const author = await ensureAuthorProfile(user.id, user.name);
    const status = input.status ?? "DRAFT";
    const slug = await uniqueNovelSlug(input.title);
    const now = new Date();
    const novel = await prisma.novel.create({
      data: {
        title: input.title,
        slug,
        synopsis: input.synopsis,
        altTitle: input.altTitle ?? null,
        description: input.description ?? null,
        coverUrl: input.coverUrl ?? null,
        language: input.language ?? "en",
        isAdult: input.isAdult ?? false,
        origin: input.origin ?? "ORIGINAL",
        status,
        visibility: status === "DRAFT" ? "UNLISTED" : "PUBLIC",
        ownerId: author.id,
        publishedAt: status === "DRAFT" ? null : now,
        completedAt: status === "COMPLETED" ? now : null,
      },
    });

    // Make the new novel visible to search as soon as it leaves draft
    // (queued; falls back to an in-process sync when Redis is unavailable).
    if (status !== "DRAFT") {
      void enqueueNovelSync(novel.id).catch(() => undefined);
    }

    return ok(novel);
  } catch (err) {
    return handleApiError(err);
  }
}
