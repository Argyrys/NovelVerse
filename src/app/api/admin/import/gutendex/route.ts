import { z } from "zod";
import { handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requirePermission } from "@/modules/auth/session";
import { ensureAuthorProfile } from "@/modules/novels/authoring";
import { importGutendexBook } from "@/modules/imports/gutendex";

const bodySchema = z.object({
  gutendexId: z.number().int().positive(),
  maxChapters: z.number().int().min(1).max(200).default(60),
});

/**
 * POST /api/admin/import/gutendex
 * Import a PUBLIC-DOMAIN book from Gutendex (Project Gutenberg catalog).
 * Creates a novel + chapters owned by the admin's author profile.
 * This is legal for public-domain texts; it does NOT scrape copyrighted sites.
 */
export async function POST(request: Request) {
  try {
    await enforceRateLimit(request, "api:admin:import", { limit: 5, windowMs: 60_000 });
    const user = await requirePermission("novel:manage-any");
    const { gutendexId, maxChapters } = await parseBody(request, bodySchema);

    const author = await ensureAuthorProfile(user.id, user.name);
    const result = await importGutendexBook({
      gutendexId,
      maxChapters,
      ownerId: author.id,
      userId: user.id,
    });

    return ok({
      novel: result.novel,
      chaptersImported: result.chaptersImported,
      source: "gutendex",
      gutendexId,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
