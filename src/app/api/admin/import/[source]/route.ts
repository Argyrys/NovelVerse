import { ApiError, handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requirePermission } from "@/modules/auth/session";
import { getSourceAdapter } from "@/integrations/sources/registry";
import { importFromSource } from "@/modules/sources/import";
import { sourceImportSchema } from "@/modules/sources/schema";

type Params = { params: Promise<{ source: string }> };

/**
 * POST /api/admin/import/:source
 *
 * Import a fanfic from a registered source adapter (`ao3`, `mtl`, ...).
 * Requires `source:manage`.
 *
 * Body: `{ url, importContent?, rightsConfirmed?, maxChapters? }`
 *
 * By default this creates an EXTERNAL_REFERENCE entry (metadata + link +
 * attribution). Storing chapter text additionally requires the source's
 * FULL_TEXT capability and `rightsConfirmed: true`; without them the request
 * is rejected by the rights gate in `src/modules/sources/rights.ts`.
 */
export async function POST(request: Request, { params }: Params) {
  try {
    const { source } = await params;

    await enforceRateLimit(request, `api:admin:import:${source}`, { limit: 5, windowMs: 60_000 });
    const user = await requirePermission("source:manage");

    const adapter = getSourceAdapter(source);
    if (!adapter) {
      throw new ApiError(404, "SOURCE_NOT_FOUND", `Unknown source "${source}".`);
    }

    const input = await parseBody(request, sourceImportSchema);
    const result = await importFromSource({
      adapter,
      url: input.url,
      user,
      importContent: input.importContent,
      rightsConfirmed: input.rightsConfirmed,
      maxChapters: input.maxChapters,
    });

    return ok(result);
  } catch (err) {
    return handleApiError(err);
  }
}
