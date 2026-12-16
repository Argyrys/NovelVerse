import { z } from "zod";

/** Shared Zod schemas for source-import API endpoints. */

/**
 * POST /api/admin/import/mtl
 *
 * `importContent` defaults to false: the safe default is a metadata-only
 * external reference. Storing chapter text additionally requires
 * `rightsConfirmed` and the source's FULL_TEXT capability (checked again
 * server-side in the rights gate).
 */
export const sourceImportSchema = z.object({
  url: z.string().trim().url().max(2048),
  importContent: z.boolean().default(false),
  rightsConfirmed: z.boolean().default(false),
  maxChapters: z.number().int().min(1).max(200).default(30),
});

export type SourceImportPayload = z.infer<typeof sourceImportSchema>;
