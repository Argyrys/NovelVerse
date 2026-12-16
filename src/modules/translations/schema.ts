import { z } from "zod";

/** Zod schemas for the translation workspace APIs. */

export const translationStatusSchema = z.enum([
  "DRAFT",
  "IN_PROGRESS",
  "IN_REVIEW",
  "APPROVED",
  "PUBLISHED",
  "REJECTED",
]);

/** BCP-47-ish language tag stored lowercase (en, es, zh-cn, pt-br …). */
export const languageCodeSchema = z
  .string()
  .trim()
  .min(2)
  .max(12)
  .regex(/^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$/, "Use a language code such as en, es or zh-CN.");

/** POST /api/translations — start a translation project for a novel. */
export const translationCreateSchema = z
  .object({
    novelId: z.string().uuid(),
    title: z.string().trim().min(1).max(200).optional(),
    sourceLanguage: languageCodeSchema,
    targetLanguage: languageCodeSchema,
    type: z.enum(["HUMAN", "MACHINE"]).default("HUMAN"),
  })
  .refine((data) => data.sourceLanguage.toLowerCase() !== data.targetLanguage.toLowerCase(), {
    message: "Source and target languages must differ.",
    path: ["targetLanguage"],
  });

export const translationListQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  novelId: z.string().uuid().optional(),
  status: translationStatusSchema.optional(),
  scope: z.enum(["all", "mine", "review"]).default("all"),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(60).default(20),
});

/** PUT /api/translations/:id/chapters/:chapterId — save draft content. */
export const chapterTranslationSaveSchema = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    content: z.string().max(1_000_000).optional(),
  })
  .refine((data) => data.title !== undefined || data.content !== undefined, {
    message: "Nothing to save.",
  });

/** POST /api/translations/:id/chapters/:chapterId/action — workflow moves. */
export const translationActionSchema = z
  .object({
    action: z.enum(["submit", "withdraw", "approve", "reject", "publish", "unpublish", "reopen"]),
    comment: z.string().trim().max(2000).optional(),
    score: z.coerce.number().int().min(1).max(5).optional(),
  })
  .refine((data) => data.action !== "reject" || !!data.comment, {
    message: "A comment is required when rejecting a translation.",
    path: ["comment"],
  });

/** PUT /api/translations/:id/glossary — replace the glossary entries. */
export const glossaryUpsertSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  entries: z
    .array(
      z.object({
        source: z.string().trim().min(1).max(200),
        target: z.string().trim().min(1).max(200),
        note: z.string().trim().max(500).optional(),
      }),
    )
    .max(500),
});

export type TranslationCreateInput = z.infer<typeof translationCreateSchema>;
export type TranslationListQuery = z.infer<typeof translationListQuerySchema>;
export type ChapterTranslationSaveInput = z.infer<typeof chapterTranslationSaveSchema>;
export type TranslationActionInput = z.infer<typeof translationActionSchema>;
export type GlossaryUpsertInput = z.infer<typeof glossaryUpsertSchema>;
