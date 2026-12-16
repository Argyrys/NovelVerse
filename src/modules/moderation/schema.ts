import { z } from "zod";
import { idSchema } from "@/modules/community/schema";

/** Zod schemas for the moderation queue APIs. */

/** POST /api/moderation/reports/:id — move a report through the queue. */
export const reportStatusActionSchema = z
  .object({
    action: z.enum(["start", "resolve", "dismiss", "reopen"]),
    resolution: z.string().trim().max(1000).optional(),
  })
  .refine((data) => (data.action === "resolve" || data.action === "dismiss" ? !!data.resolution : true), {
    message: "Add a resolution note before closing a report.",
    path: ["resolution"],
  });

/**
 * POST /api/moderation/actions — apply a moderation action.
 * Content actions target reviews/comments; WARN/BAN/UNBAN target a user and
 * require a reason.
 */
export const moderationActionSchema = z
  .object({
    targetType: z.enum(["REVIEW", "COMMENT", "USER"]),
    targetId: idSchema,
    action: z.enum(["HIDE", "DELETE", "RESTORE", "WARN", "BAN", "UNBAN"]),
    reason: z.string().trim().min(1).max(500).optional(),
    notes: z.string().trim().max(1000).optional(),
  })
  .refine((data) => data.targetType === "USER" || ["HIDE", "DELETE", "RESTORE"].includes(data.action), {
    message: "Reviews and comments are hidden, deleted or restored.",
    path: ["action"],
  })
  .refine((data) => data.targetType !== "USER" || ["WARN", "BAN", "UNBAN"].includes(data.action), {
    message: "User moderation is warning, banning or unbanning.",
    path: ["action"],
  })
  .refine((data) => data.action !== "WARN" || !!data.reason, {
    message: "A reason is required when warning a user.",
    path: ["reason"],
  })
  .refine((data) => data.action !== "BAN" || !!data.reason, {
    message: "A reason is required when banning a user.",
    path: ["reason"],
  });

export const reportListQuerySchema = z.object({
  status: z.enum(["OPEN", "REVIEWING", "RESOLVED", "DISMISSED"]).optional(),
  targetType: z.enum(["NOVEL", "CHAPTER", "REVIEW", "COMMENT", "USER", "TRANSLATION"]).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const moderationActionListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export type ReportStatusActionInput = z.infer<typeof reportStatusActionSchema>;
export type ModerationActionInput = z.infer<typeof moderationActionSchema>;
export type ReportListQuery = z.infer<typeof reportListQuerySchema>;
export type ModerationActionListQuery = z.infer<typeof moderationActionListQuerySchema>;
