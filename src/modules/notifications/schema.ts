import { z } from "zod";

/** Zod schemas for the notifications API. */

const boolish = z
  .union([z.boolean(), z.enum(["true", "false"])])
  .transform((value) => value === true || value === "true");

/** GET /api/notifications */
export const notificationListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  unread: boolish.optional(),
});

/** PATCH /api/notifications/:id */
export const notificationUpdateSchema = z.object({
  read: boolish,
});

export type NotificationListQuery = z.infer<typeof notificationListQuerySchema>;
export type NotificationUpdateInput = z.infer<typeof notificationUpdateSchema>;
