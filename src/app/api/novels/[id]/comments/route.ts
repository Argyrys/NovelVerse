import { handleApiError, ok, parseBody, parseSearchParams } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { getCurrentUser, requireUser } from "@/modules/auth/session";
import {
  commentCreateSchema,
  commentListQuerySchema,
} from "@/modules/community/schema";
import { createComment, listComments } from "@/modules/community/queries";

type Params = { params: Promise<{ id: string }> };

/** GET /api/novels/:id/comments — discussion on the novel page. */
export async function GET(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:comments", { limit: 120, windowMs: 60_000 });
    const { id } = await params;
    const user = await getCurrentUser();
    const query = parseSearchParams(request, commentListQuerySchema);
    return ok(await listComments({ novelId: id }, query, user));
  } catch (err) {
    return handleApiError(err);
  }
}

/** POST /api/novels/:id/comments — comment or reply on the novel page. */
export async function POST(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:comments:write", { limit: 30, windowMs: 60_000 });
    const { id } = await params;
    const user = await requireUser();
    const input = await parseBody(request, commentCreateSchema);
    return ok(await createComment({ novelId: id }, user, input));
  } catch (err) {
    return handleApiError(err);
  }
}
