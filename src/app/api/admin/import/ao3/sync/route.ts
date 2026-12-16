import { z } from "zod";
import { handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requirePermission } from "@/modules/auth/session";
import { prisma } from "@/server/db/prisma";
import { syncAo3Catalog } from "@/modules/imports/ao3-catalog";

const bodySchema = z.object({
  limit: z.number().int().min(1).max(1000).default(100),
  tags: z.array(z.string().trim().min(1).max(80)).max(20).optional(),
  maxPages: z.number().int().min(1).max(100).default(10),
});

/**
 * POST /api/admin/import/ao3/sync
 * Bulk-import AO3 work metadata as EXTERNAL_REFERENCE catalog entries
 * (metadata + link only, never fanfic chapter text). Requires `source:manage`.
 *
 * Body: `{ limit?, tags?, maxPages? }`
 * Rate-limited hard: AO3 is donor-funded and pages are fetched sequentially
 * with a long delay (AO3_FETCH_DELAY_MS).
 */
export async function POST(request: Request) {
  try {
    await enforceRateLimit(request, "api:admin:import:ao3:sync", { limit: 2, windowMs: 60_000 });
    await requirePermission("source:manage");

    const input = await parseBody(request, bodySchema);
    const existing = await prisma.novel.count();

    const result = await syncAo3Catalog({
      targetCount: existing + input.limit,
      existingCount: existing,
      tags: input.tags,
      maxPages: input.maxPages,
    });

    return ok(result);
  } catch (err) {
    return handleApiError(err);
  }
}
