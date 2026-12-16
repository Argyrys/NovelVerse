import { handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { commentUpdateSchema } from "@/modules/community/schema";
import { deleteOwnComment, updateComment } from "@/modules/community/queries";

type Params = { params: Promise<{ id: string }> };

/** PATCH /api/comments/:id — edit the caller's own comment. */
export async function PATCH(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:comments:write", { limit: 30, windowMs: 60_000 });
    const { id } = await params;
    const user = await requireUser();
    const input = await parseBody(request, commentUpdateSchema);
    return ok(await updateComment(id, user, input.body));
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * DELETE /api/comments/:id — the author removes their own comment, or the
 * novel's owner moderates discussion on their own work. Moderators use the
 * audited moderation API instead.
 */
export async function DELETE(request: Request, { params }: Params) {
  try {
    await enforceRateLimit(request, "api:comments:write", { limit: 30, windowMs: 60_000 });
    const { id } = await params;
    const user = await requireUser();
    await deleteOwnComment(id, user);
    return ok({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
