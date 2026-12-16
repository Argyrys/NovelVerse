import { z } from "zod";

/** POST /api/progress — upsert the signed-in reader's position. */
export const progressInputSchema = z.object({
  novelId: z.string().uuid(),
  chapterId: z.string().uuid(),
  percentage: z.number().min(0).max(100),
  position: z.number().min(0).max(2_000_000).default(0),
  completed: z.boolean().default(false),
});

/** GET /api/progress — optional single-novel filter. */
export const progressQuerySchema = z.object({
  novelId: z.string().uuid().optional(),
});

export type ProgressInput = z.infer<typeof progressInputSchema>;
