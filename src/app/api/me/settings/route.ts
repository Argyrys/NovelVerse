import { z } from "zod";
import { handleApiError, ok, parseBody } from "@/server/api/http";
import { enforceRateLimit } from "@/server/api/rate-limit";
import { requireUser } from "@/modules/auth/session";
import { prisma } from "@/server/db/prisma";

const settingsSchema = z.object({
  fontSize: z.number().int().min(12).max(32).optional(),
  fontFamily: z.enum(["serif", "sans", "mono"]).optional(),
  lineHeight: z.number().min(1.2).max(2.4).optional(),
  readingWidth: z.number().int().min(420).max(1100).optional(),
  theme: z.enum(["dark", "light", "sepia"]).optional(),
  defaultTranslationType: z.enum(["ORIGINAL", "MACHINE", "HUMAN"]).optional(),
  emailNotifications: z.boolean().optional(),
  pushNotifications: z.boolean().optional(),
});

/**
 * PATCH /api/me/settings
 * Persists reader preferences for authenticated users (guests keep their
 * preferences in localStorage only).
 */
export async function PATCH(request: Request) {
  try {
    await enforceRateLimit(request, "api:settings", { limit: 60, windowMs: 60_000 });
    const user = await requireUser();
    const input = await parseBody(request, settingsSchema);

    const settings = await prisma.userSettings.upsert({
      where: { userId: user.id },
      create: { userId: user.id, ...input },
      update: input,
    });

    return ok({ settings });
  } catch (err) {
    return handleApiError(err);
  }
}

/** GET /api/me/settings — current preferences (defaults when unset). */
export async function GET() {
  try {
    const user = await requireUser();
    const settings = await prisma.userSettings.findUnique({ where: { userId: user.id } });
    return ok({ settings });
  } catch (err) {
    return handleApiError(err);
  }
}
