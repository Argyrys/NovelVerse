import { z } from "zod";

/** Zod schemas for reviews, comments and user reports. */

/**
 * Resource ids. Prisma rows use uuid(); Better Auth issues non-UUID user ids,
 * so validation accepts any opaque id of a sane length.
 */
export const idSchema = z.string().trim().min(8).max(64);

/** POST /api/novels/:id/reviews — create or update the caller's review. */
export const reviewUpsertSchema = z.object({
  rating: z.coerce.number().int().min(1).max(5),
  title: z.string().trim().max(200).optional(),
  body: z.string().trim().max(5000).optional(),
});

/** POST /api/{novels,chapters}/:id/comments — create a comment or reply. */
export const commentCreateSchema = z.object({
  body: z.string().trim().min(1).max(2000),
  parentId: idSchema.optional(),
});

/** PATCH /api/comments/:id — edit an existing comment. */
export const commentUpdateSchema = z.object({
  body: z.string().trim().min(1).max(2000),
});

/** Reasons a reader can attach when flagging content. */
export const REPORT_REASONS = [
  "spam",
  "harassment",
  "spoiler",
  "plagiarism",
  "copyright",
  "adult_content",
  "other",
] as const;

/** POST /api/reports — flag content for the moderation queue. */
export const reportCreateSchema = z
  .object({
    targetType: z.enum(["NOVEL", "CHAPTER", "REVIEW", "COMMENT", "USER", "TRANSLATION"]),
    targetId: idSchema,
    reason: z.enum(REPORT_REASONS),
    details: z.string().trim().max(1000).optional(),
  })
  .refine((data) => data.reason !== "other" || !!data.details, {
    message: "Describe the issue when choosing “other”.",
    path: ["details"],
  });

export const commentListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export type ReviewUpsertInput = z.infer<typeof reviewUpsertSchema>;
export type CommentCreateInput = z.infer<typeof commentCreateSchema>;
export type CommentUpdateInput = z.infer<typeof commentUpdateSchema>;
export type ReportCreateInput = z.infer<typeof reportCreateSchema>;
export type ReportReason = (typeof REPORT_REASONS)[number];
export type CommentListQuery = z.infer<typeof commentListQuerySchema>;
