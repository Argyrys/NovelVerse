import { z } from "zod";
import { idSchema } from "@/modules/community/schema";

/**
 * Zod schemas for the admin API. Ids are opaque because Better Auth issues
 * non-UUID user ids.
 */

/** GET /api/admin/users */
export const adminUserListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
  q: z.string().trim().max(100).optional(),
  role: z.enum(["READER", "AUTHOR", "TRANSLATOR", "MODERATOR", "ADMIN"]).optional(),
  status: z.enum(["ACTIVE", "SUSPENDED", "DELETED"]).optional(),
});

/** PATCH /api/admin/users/:id — change role and/or account status. */
export const adminUserUpdateSchema = z
  .object({
    role: z.enum(["READER", "AUTHOR", "TRANSLATOR", "MODERATOR", "ADMIN"]).optional(),
    status: z.enum(["ACTIVE", "SUSPENDED", "DELETED"]).optional(),
    reason: z.string().trim().max(500).optional(),
  })
  .refine((value) => value.role !== undefined || value.status !== undefined, {
    message: "Provide at least one of role or status.",
    path: ["role"],
  });

/** PUT /api/admin/roles/:role/permissions — replace a role's grants. */
export const rolePermissionsUpdateSchema = z.object({
  permissions: z.array(z.string().trim().min(1).max(64)).max(64),
});

/** POST /api/takedowns — public copyright takedown intake. */
export const takedownCreateSchema = z
  .object({
    reporterName: z.string().trim().min(2).max(120),
    reporterEmail: z.email().max(200),
    reporterRole: z.enum(["OWNER", "AGENT", "AUTHORIZED"]).optional(),
    novelId: idSchema.optional(),
    chapterId: idSchema.optional(),
    sourceUrl: z.url().max(500).optional(),
    reason: z.string().trim().min(20).max(4000),
    evidenceUrl: z.url().max(500).optional(),
  })
  .refine((data) => !!data.novelId || !!data.sourceUrl || !!data.chapterId, {
    message: "Point us at the work: a novel/chapter here, or a source URL.",
    path: ["novelId"],
  });

/** POST /api/admin/takedowns/:id — move a takedown request along. */
export const takedownResolveSchema = z
  .object({
    action: z.enum(["start", "reopen", "uphold", "reject"]),
    note: z.string().trim().max(1000).optional(),
  })
  .refine((data) => data.action !== "uphold" && data.action !== "reject" ? true : !!data.note, {
    message: "Add a resolution note before deciding on a request.",
    path: ["note"],
  });

export type AdminUserListQuery = z.infer<typeof adminUserListQuerySchema>;
export type AdminUserUpdateInput = z.infer<typeof adminUserUpdateSchema>;
export type RolePermissionsUpdateInput = z.infer<typeof rolePermissionsUpdateSchema>;
export type TakedownResolveInput = z.infer<typeof takedownResolveSchema>;
export type TakedownCreateInput = z.infer<typeof takedownCreateSchema>;