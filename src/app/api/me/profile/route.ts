import { z } from "zod";
import { handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { prisma } from "@/server/db/prisma";

const profileSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  avatarUrl: z.string().url().max(2000).nullable().optional(),
});

/**
 * PATCH /api/me/profile — update the current user's own profile fields.
 * Avatar is stored on UserProfile (and mirrored to Author.avatarUrl when the
 * user has an author profile) so existing author cards render it.
 */
export async function PATCH(request: Request) {
  try {
    await enforceRateLimit(request, "api:me:profile", { limit: 30, windowMs: 60_000 });
    const user = await requireUser();
    const input = await parseBody(request, profileSchema);

    const profile = await prisma.$transaction(async (tx) => {
      if (input.name !== undefined) {
        await tx.user.update({ where: { id: user.id }, data: { name: input.name } });
      }

      const nextProfile = await tx.userProfile.upsert({
        where: { userId: user.id },
        create: {
          userId: user.id,
          ...(input.name !== undefined ? { displayName: input.name } : {}),
          ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
        },
        update: {
          ...(input.name !== undefined ? { displayName: input.name } : {}),
          ...(input.avatarUrl !== undefined ? { avatarUrl: input.avatarUrl } : {}),
        },
        select: { avatarUrl: true, displayName: true },
      });

      // Keep the public author card in sync when this user is an author.
      if (input.avatarUrl !== undefined && user.authorId) {
        await tx.author.update({ where: { id: user.authorId }, data: { avatarUrl: input.avatarUrl } });
      }

      const freshUser = await tx.user.findUnique({ where: { id: user.id }, select: { id: true, name: true, email: true } });
      return { ...freshUser, avatarUrl: nextProfile.avatarUrl };
    });

    return ok({ profile });
  } catch (err) {
    return handleApiError(err);
  }
}
