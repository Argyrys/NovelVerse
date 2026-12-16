import { z } from "zod";

/** Shared Zod schemas for novel/chapter API endpoints. */

export const novelStatusSchema = z.enum(["DRAFT", "ONGOING", "COMPLETED", "HIATUS", "DROPPED"]);
export const novelOriginSchema = z.enum(["ORIGINAL", "LICENSED", "EXTERNAL_REFERENCE", "AUTHORIZED_IMPORT"]);
export const novelSortSchema = z.enum(["TRENDING", "LATEST", "POPULAR", "RATING", "NEWEST", "WORDS"]);

export const novelListQuerySchema = z.object({
  q: z.string().trim().max(200).optional(),
  genre: z.string().trim().max(80).optional(),
  tag: z.string().trim().max(80).optional(),
  status: novelStatusSchema.optional(),
  origin: novelOriginSchema.optional(),
  language: z.string().trim().max(12).optional(),
  sort: novelSortSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(60).default(24),
});

export type NovelListQuery = z.infer<typeof novelListQuerySchema>;

export const chapterListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});

export const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(200),
  limit: z.coerce.number().int().min(1).max(25).default(10),
  genre: z.string().trim().max(80).optional(),
  tag: z.string().trim().max(80).optional(),
  status: novelStatusSchema.optional(),
  origin: novelOriginSchema.optional(),
  sort: novelSortSchema.optional(),
});

export const idParamSchema = z.string().uuid();

/** POST /api/novels — create a novel (author sets the owner to themselves). */
export const novelCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  synopsis: z.string().trim().min(1).max(2000),
  altTitle: z.string().trim().max(200).optional(),
  description: z.string().trim().max(5000).optional(),
  coverUrl: z.string().url().nullable().optional(),
  language: z.string().trim().min(2).max(12).optional(),
  isAdult: z.boolean().optional(),
  origin: novelOriginSchema.optional(),
  status: novelStatusSchema.optional(),
});

export const novelUpdateSchema = novelCreateSchema.partial().extend({
  status: novelStatusSchema.optional(),
  visibility: z.enum(["PUBLIC", "UNLISTED", "PRIVATE"]).optional(),
});

/** POST /api/novels/:id/chapters — create a chapter (number defaults to max+1). */
export const chapterCreateSchema = z.object({
  title: z.string().trim().min(1).max(200),
  content: z.string().optional(),
  number: z.coerce.number().int().min(1).optional(),
  status: z.enum(["DRAFT", "SCHEDULED", "PUBLISHED"]).optional(),
  scheduledAt: z.string().datetime().optional(),
});

export const chapterUpdateSchema = z.object({
  title: z.string().trim().min(1).max(200).optional(),
  content: z.string().optional(),
  status: z.enum(["DRAFT", "SCHEDULED", "PUBLISHED"]).optional(),
  scheduledAt: z.string().datetime().optional(),
}).refine((data) => Object.keys(data).length > 0, {
  message: "At least one field is required",
});
