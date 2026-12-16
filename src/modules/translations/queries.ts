import type { Prisma } from "@prisma/client";
import { ApiError, paginationMeta } from "@/server/api/http";
import { prisma } from "@/server/db/prisma";
import { userHasPermission } from "@/modules/auth/permissions";
import { isStaff, type CurrentUser } from "@/modules/auth/session";
import { canViewTranslation, translationAccess } from "./permissions";
import type { TranslationListQuery } from "./schema";
import {
  deriveTranslationStatus,
  translationProgress,
  translationStats,
  type TranslationStatusValue,
} from "./workflow";
import type {
  GlossaryEntry,
  TranslationChapterRowDTO,
  TranslationDetailDTO,
  TranslationListItemDTO,
  TranslationListResult,
  TranslationReviewDTO,
  TranslationWorkspaceDTO,
} from "./types";

/**
 * Translation workspace queries.
 *
 * Visibility: a project is visible to its creator, the novel's owning author
 * and anyone with `translation:review` (admins). Everyone else gets 404 so
 * unpublished translation work never leaks.
 */

function visibleTranslationWhere(user: CurrentUser): Prisma.TranslationWhereInput {
  if (userHasPermission(user, "translation:review")) return {};
  const clauses: Prisma.TranslationWhereInput[] = [{ createdById: user.id }];
  if (user.authorId) clauses.push({ novel: { ownerId: user.authorId } });
  return { OR: clauses };
}

function parseEntries(json: unknown): GlossaryEntry[] {
  if (!Array.isArray(json)) return [];
  const entries: GlossaryEntry[] = [];
  for (const raw of json) {
    if (!raw || typeof raw !== "object") continue;
    const entry = raw as Record<string, unknown>;
    if (typeof entry.source !== "string" || typeof entry.target !== "string") continue;
    entries.push({
      source: entry.source,
      target: entry.target,
      ...(typeof entry.note === "string" && entry.note ? { note: entry.note } : {}),
    });
  }
  return entries;
}

type TranslationRow = {
  id: string;
  novelId: string;
  title: string;
  sourceLanguage: string;
  targetLanguage: string;
  type: string;
  status: string;
  createdById: string | null;
  createdAt: Date;
  updatedAt: Date;
  novel: { id: string; slug: string; title: string; coverUrl: string | null; language: string; ownerId: string | null };
  createdBy: { name: string } | null;
  chapters: Array<{ status: string }>;
};

function toListItem(row: TranslationRow): TranslationListItemDTO {
  const statuses = row.chapters.map((chapter) => chapter.status as TranslationStatusValue);
  return {
    id: row.id,
    novelId: row.novelId,
    novel: {
      slug: row.novel.slug,
      title: row.novel.title,
      coverUrl: row.novel.coverUrl,
      language: row.novel.language,
    },
    title: row.title,
    sourceLanguage: row.sourceLanguage,
    targetLanguage: row.targetLanguage,
    type: row.type as TranslationListItemDTO["type"],
    status: deriveTranslationStatus(statuses),
    createdByName: row.createdBy?.name ?? null,
    stats: translationStats(statuses),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

const listInclude = {
  novel: { select: { id: true, slug: true, title: true, coverUrl: true, language: true, ownerId: true } },
  createdBy: { select: { name: true } },
  chapters: { select: { status: true } },
} as const;

/** Paged list of translation projects visible to the viewer. */
export async function listTranslations(
  query: TranslationListQuery,
  user: CurrentUser,
): Promise<TranslationListResult> {
  const mine = {
    OR: [
      { createdById: user.id },
      ...(user.authorId ? [{ novel: { ownerId: user.authorId } }] : []),
    ],
  };

  const where = {
    AND: [
      visibleTranslationWhere(user),
      query.novelId ? { novelId: query.novelId } : {},
      query.status ? { status: query.status } : {},
      query.scope === "mine" ? mine : {},
      query.scope === "review" ? { chapters: { some: { status: "IN_REVIEW" as const } } } : {},
      query.q
        ? {
            OR: [
              { title: { contains: query.q, mode: "insensitive" as const } },
              { novel: { title: { contains: query.q, mode: "insensitive" as const } } },
            ],
          }
        : {},
    ],
  };

  const [total, rows] = await Promise.all([
    prisma.translation.count({ where }),
    prisma.translation.findMany({
      where,
      orderBy: { updatedAt: "desc" },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      include: listInclude,
    }),
  ]);

  return {
    items: rows.map((row) => toListItem(row as unknown as TranslationRow)),
    meta: paginationMeta(query.page, query.pageSize, total),
  };
}

/** Full detail for one project (404 when not visible to the viewer). */
export async function getTranslationDetail(
  id: string,
  user: CurrentUser,
): Promise<TranslationDetailDTO> {
  const row = await prisma.translation.findUnique({
    where: { id },
    include: {
      ...listInclude,
      glossaries: { orderBy: { createdAt: "asc" as const }, take: 1 },
    },
  });
  if (!row || !canViewTranslation(user, row.novel, row.createdById)) {
    throw ApiError.notFound("Translation not found.");
  }

  const item = toListItem(row as unknown as TranslationRow);
  const glossary = row.glossaries[0];

  return {
    ...item,
    progress: translationProgress(item.stats),
    glossary: glossary
      ? { id: glossary.id, name: glossary.name, entries: parseEntries(glossary.entries) }
      : null,
    permissions: translationAccess(user, row.novel, row.createdById),
  };
}

/**
 * Every chapter of the novel paired with its translation row (or null when
 * untranslated). Unpublished chapters are only visible to reviewers/owners.
 */
export async function listTranslationChapters(
  translationId: string,
  user: CurrentUser,
): Promise<TranslationChapterRowDTO[]> {
  const translation = await prisma.translation.findUnique({
    where: { id: translationId },
    include: { novel: { select: { id: true, ownerId: true } } },
  });
  if (!translation || !canViewTranslation(user, translation.novel, translation.createdById)) {
    throw ApiError.notFound("Translation not found.");
  }

  const access = translationAccess(user, translation.novel, translation.createdById);
  const includeUnpublished = access.canReview || isStaff(user);

  const [chapters, rows] = await Promise.all([
    prisma.chapter.findMany({
      where: {
        novelId: translation.novelId,
        deletedAt: null,
        ...(includeUnpublished ? {} : { status: "PUBLISHED" as const }),
      },
      orderBy: { number: "asc" },
      select: { id: true, number: true, title: true, status: true },
    }),
    prisma.chapterTranslation.findMany({
      where: { translationId },
      select: { id: true, chapterId: true, title: true, status: true, wordCount: true, updatedAt: true },
    }),
  ]);

  const byChapter = new Map(rows.map((row) => [row.chapterId, row]));
  return chapters.map((chapter) => {
    const row = byChapter.get(chapter.id);
    return {
      chapterId: chapter.id,
      number: chapter.number,
      title: chapter.title,
      status: chapter.status,
      translation: row
        ? {
            id: row.id,
            title: row.title,
            status: row.status as TranslationStatusValue,
            wordCount: row.wordCount,
            updatedAt: row.updatedAt,
          }
        : null,
    };
  });
}

/** Editor payload: source chapter + existing translation + review history. */
export async function getTranslationWorkspace(
  translationId: string,
  chapterId: string,
  user: CurrentUser,
): Promise<TranslationWorkspaceDTO> {
  const translation = await prisma.translation.findUnique({
    where: { id: translationId },
    include: { novel: { select: { id: true, slug: true, title: true, ownerId: true } } },
  });
  if (!translation || !canViewTranslation(user, translation.novel, translation.createdById)) {
    throw ApiError.notFound("Translation not found.");
  }
  const access = translationAccess(user, translation.novel, translation.createdById);

  const chapter = await prisma.chapter.findFirst({
    where: { id: chapterId, novelId: translation.novelId, deletedAt: null },
    select: { id: true, number: true, title: true, content: true, wordCount: true, status: true },
  });
  if (!chapter) throw ApiError.notFound("Chapter not found.");
  if (chapter.status !== "PUBLISHED" && !(access.canReview || isStaff(user))) {
    throw ApiError.notFound("Chapter not found.");
  }

  const row = await prisma.chapterTranslation.findUnique({
    where: { chapterId_translationId: { chapterId, translationId } },
  });

  const [reviews, glossary] = await Promise.all([
    row
      ? prisma.translationReview.findMany({
          where: { chapterTranslationId: row.id },
          orderBy: { createdAt: "desc" },
          include: { reviewer: { select: { name: true } } },
        })
      : Promise.resolve([]),
    prisma.translationGlossary.findFirst({
      where: { translationId },
      orderBy: { createdAt: "asc" },
    }),
  ]);

  return {
    translation: {
      id: translation.id,
      novelId: translation.novelId,
      novelSlug: translation.novel.slug,
      novelTitle: translation.novel.title,
      title: translation.title,
      sourceLanguage: translation.sourceLanguage,
      targetLanguage: translation.targetLanguage,
      type: translation.type,
      status: translation.status as TranslationStatusValue,
      permissions: access,
    },
    chapter: {
      id: chapter.id,
      number: chapter.number,
      title: chapter.title,
      content: chapter.content,
      wordCount: chapter.wordCount,
    },
    chapterTranslation: row
      ? {
          id: row.id,
          title: row.title,
          content: row.content,
          wordCount: row.wordCount,
          status: row.status as TranslationStatusValue,
          version: row.version,
          updatedAt: row.updatedAt,
        }
      : null,
    reviews: reviews.map(
      (review): TranslationReviewDTO => ({
        id: review.id,
        status: review.status as TranslationStatusValue,
        comment: review.comment,
        score: review.score,
        reviewerName: review.reviewer.name,
        createdAt: review.createdAt,
      }),
    ),
    glossary: parseEntries(glossary?.entries),
  };
}

/** Recompute the denormalized project status from its chapter rows. */
export async function recomputeTranslationStatus(translationId: string): Promise<void> {
  const rows = await prisma.chapterTranslation.findMany({
    where: { translationId },
    select: { status: true },
  });
  await prisma.translation.update({
    where: { id: translationId },
    data: { status: deriveTranslationStatus(rows.map((row) => row.status as TranslationStatusValue)) },
  });
}

/* -------------------------------------------------------------------------- */
/* Reader-facing helpers (language switching)                                  */
/* -------------------------------------------------------------------------- */

/** Published translation content for a chapter in a given language, if any. */
export async function getPublishedChapterTranslation(chapterId: string, language: string) {
  return prisma.chapterTranslation.findFirst({
    where: { chapterId, status: "PUBLISHED", translation: { targetLanguage: language } },
    select: { title: true, content: true, wordCount: true, language: true },
  });
}

/** Languages with at least one published translated chapter on a novel. */
export async function getPublishedTranslationLanguages(novelId: string): Promise<string[]> {
  const rows = await prisma.translation.findMany({
    where: { novelId, chapters: { some: { status: "PUBLISHED" } } },
    select: { targetLanguage: true },
    distinct: ["targetLanguage"],
  });
  return rows.map((row) => row.targetLanguage);
}

/** Published translations of a novel in one language (chapterId + title). */
export async function getPublishedTranslationChapters(
  novelId: string,
  language: string,
): Promise<Array<{ chapterId: string; title: string }>> {
  const rows = await prisma.chapterTranslation.findMany({
    where: { status: "PUBLISHED", translation: { novelId, targetLanguage: language } },
    select: { chapterId: true, title: true },
  });
  return rows;
}
