import { z } from "zod";
import { handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requirePermission } from "@/modules/auth/session";
import { ensureAuthorProfile } from "@/modules/novels/authoring";
import { syncGutendexCatalog } from "@/modules/imports/gutendex";

const bodySchema = z.object({
  limit: z.number().int().min(1).max(50).default(12),
  maxChapters: z.number().int().min(1).max(200).default(40),
});

/**
 * POST /api/admin/import/gutendex/sync
 * Bulk-import popular PUBLIC-DOMAIN books from Project Gutenberg (Gutendex).
 * Long-running: the request fetches each book's text; failures are reported
 * per book in the result instead of aborting the batch.
 */
export async function POST(request: Request) {
  try {
    await enforceRateLimit(request, "api:admin:import:sync", { limit: 2, windowMs: 60_000 });
    const user = await requirePermission("novel:manage-any");
    const { limit, maxChapters } = await parseBody(request, bodySchema);

    const author = await ensureAuthorProfile(user.id, user.name);
    const result = await syncGutendexCatalog({
      limit,
      maxChapters,
      ownerId: author.id,
      userId: user.id,
    });

    return ok(result);
  } catch (err) {
    return handleApiError(err);
  }
}
