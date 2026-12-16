import type { Prisma } from "@prisma/client";
import { ApiError, paginationMeta } from "@/server/api/http";
import { prisma } from "@/server/db/prisma";
import type { CurrentUser } from "@/modules/auth/session";
import {
  canDeleteContent,
  canEditContent,
  canModerate,
  canReviewNovel,
  visibleContentWhere,
} from "./permissions";
import type {
  CommentCreateInput,
  CommentListQuery,
  ReportCreateInput,
  ReviewUpsertInput,
} from "./schema";
import type {
  CommentDTO,
  CommentPageDTO,
  CommunityUserDTO,
  ReviewDTO,
  ReviewSummaryDTO,
} from "./types";

const userSelect = { id: true, name: true, image: true, username: true } as const;

type ReviewRow = Prisma.ReviewGetPayload<{ include: { user: { select: typeof userSelect } } }>;
type CommentRow = Prisma.CommentGetPayload<{ include: { user: { select: typeof userSelect } } }>;

// ---------------------------------------------------------------------------
// Visibility helpers
// ---------------------------------------------------------------------------

/**
 * Public rows are VISIBLE and not deleted. Authors additionally see their own
 * hidden rows (flagged in the UI), moderators see every non-deleted row.
 */
function reviewVisibilityWhere(user: CurrentUser | null): Prisma.ReviewWhereInput {
  if (canModerate(user)) return { deletedAt: null };
  if (user) {
    return {
      deletedAt: null,
      OR: [{ status: "VISIBLE" }, { userId: user.id, status: { not: "REMOVED" } }],
    };
  }
  return { ...visibleContentWhere(), deletedAt: null };
}

function commentVisibilityWhere(user: CurrentUser | null): Prisma.CommentWhereInput {
  if (canModerate(user)) return { deletedAt: null };
  if (user) {
    return {
      deletedAt: null,
      OR: [{ status: "VISIBLE" }, { userId: user.id, status: { not: "REMOVED" } }],
    };
  }
  return { ...visibleContentWhere(), deletedAt: null };
}

function mapReview(row: ReviewRow, viewerId?: string): ReviewDTO {
  return {
    id: row.id,
    novelId: row.novelId,
    rating: row.rating,
    title: row.title,
    body: row.body,
    status: row.status,
    createdAt: row.createdAt,
    user: row.user satisfies CommunityUserDTO,
    isOwn: viewerId === row.userId,
  };
}

function mapComment(row: CommentRow, viewerId?: string, replies: CommentDTO[] = []): CommentDTO {
  return {
    id: row.id,
    body: row.body,
    status: row.status,
    parentId: row.parentId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    user: row.user satisfies CommunityUserDTO,
    isOwn: viewerId === row.userId,
    replies,
  };
}

// ---------------------------------------------------------------------------
// Reviews
// ---------------------------------------------------------------------------

export async function listReviews(
  novelId: string,
  query: { page: number; pageSize: number },
  user: CurrentUser | null,
): Promise<{ items: ReviewDTO[]; meta: ReturnType<typeof paginationMeta> }> {
  const novel = await prisma.novel.findUnique({
    where: { id: novelId },
    select: { id: true, deletedAt: true },
  });
  if (!novel || novel.deletedAt) throw ApiError.notFound("Novel not found.");

  const where: Prisma.ReviewWhereInput = { novelId, ...reviewVisibilityWhere(user) };
  const [rows, total] = await Promise.all([
    prisma.review.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      include: { user: { select: userSelect } },
    }),
    prisma.review.count({ where }),
  ]);
  return {
    items: rows.map((row) => mapReview(row, user?.id)),
    meta: paginationMeta(query.page, query.pageSize, total),
  };
}

/** Visible review count for the tab label. */
export function countReviews(novelId: string): Promise<number> {
  return prisma.review.count({ where: { novelId, ...visibleContentWhere() } });
}

/** Live average/count from visible reviews — always matches the tab contents. */
export async function getNovelReviewSummary(novelId: string): Promise<ReviewSummaryDTO> {
  const agg = await prisma.review.aggregate({
    where: { novelId, ...visibleContentWhere() },
    _avg: { rating: true },
    _count: { _all: true },
  });
  return {
    avg: Math.round((agg._avg.rating ?? 0) * 10) / 10,
    count: agg._count._all,
  };
}

/**
 * Keep the denormalized novel rating in sync with real review rows. The seed
 * ships placeholder aggregates for demo purposes; once reviews exist they are
 * the single source of truth (zero visible reviews resets to 0).
 */
export async function recomputeNovelRating(novelId: string): Promise<void> {
  const agg = await prisma.review.aggregate({
    where: { novelId, ...visibleContentWhere() },
    _avg: { rating: true },
    _count: { _all: true },
  });
  const count = agg._count._all;
  await prisma.novel.update({
    where: { id: novelId },
    data: {
      ratingAvg: count === 0 ? 0 : Math.round((agg._avg.rating ?? 0) * 100) / 100,
      ratingCount: count,
    },
  });
}

async function requireReviewableNovel(novelId: string, user: CurrentUser) {
  const novel = await prisma.novel.findUnique({
    where: { id: novelId },
    select: { id: true, ownerId: true, deletedAt: true },
  });
  if (!novel || novel.deletedAt) throw ApiError.notFound("Novel not found.");
  if (!canReviewNovel(user, novel)) {
    throw ApiError.forbidden("You cannot review your own novel.");
  }
  return novel;
}

/** Create or update the caller's review (unique per novel + user). */
export async function upsertReview(
  novelId: string,
  user: CurrentUser,
  input: ReviewUpsertInput,
): Promise<ReviewDTO> {
  await requireReviewableNovel(novelId, user);

  const existing = await prisma.review.findUnique({
    where: { novelId_userId: { novelId, userId: user.id } },
    include: { user: { select: userSelect } },
  });
  if (existing?.status === "REMOVED") {
    throw ApiError.forbidden("This review was removed by moderation.");
  }

  const data = {
    rating: input.rating,
    title: input.title ?? null,
    body: input.body ?? null,
  };

  const row = existing
    ? await prisma.review.update({
        where: { id: existing.id },
        data,
        include: { user: { select: userSelect } },
      })
    : await prisma.review.create({
        data: { ...data, novelId, userId: user.id, status: "VISIBLE" },
        include: { user: { select: userSelect } },
      });

  await recomputeNovelRating(novelId);
  return mapReview(row, user.id);
}

/** The caller's own review on a novel (for pre-filling the form). */
export async function getOwnReview(
  novelId: string,
  userId: string,
): Promise<ReviewDTO | null> {
  const row = await prisma.review.findUnique({
    where: { novelId_userId: { novelId, userId } },
    include: { user: { select: userSelect } },
  });
  if (!row || row.deletedAt || row.status === "REMOVED") return null;
  return mapReview(row, userId);
}

/** Delete the caller's own review (moderators use the moderation API). */export async function deleteOwnReview(novelId: string, user: CurrentUser): Promise<void> {
  const existing = await prisma.review.findUnique({
    where: { novelId_userId: { novelId, userId: user.id } },
    select: { id: true, status: true, deletedAt: true },
  });
  if (!existing || existing.deletedAt || existing.status === "REMOVED") {
    throw ApiError.notFound("You have no review on this novel.");
  }
  await prisma.review.update({
    where: { id: existing.id },
    data: { status: "REMOVED", deletedAt: new Date() },
  });
  await recomputeNovelRating(novelId);
}

// ---------------------------------------------------------------------------
// Comments
// ---------------------------------------------------------------------------

export type CommentTarget = { chapterId: string } | { novelId: string };

/**
 * Resolve + validate a comment target: published chapters of live novels and
 * non-private novels. Returns the canonical column pair for the row.
 */
async function resolveCommentTarget(target: CommentTarget): Promise<{
  chapterId: string | null;
  novelId: string | null;
}> {
  if ("chapterId" in target) {
    const chapter = await prisma.chapter.findUnique({
      where: { id: target.chapterId },
      select: {
        id: true,
        status: true,
        deletedAt: true,
        novel: { select: { id: true, ownerId: true, visibility: true, deletedAt: true } },
      },
    });
    if (
      !chapter ||
      chapter.deletedAt ||
      chapter.status !== "PUBLISHED" ||
      chapter.novel.deletedAt ||
      chapter.novel.visibility === "PRIVATE"
    ) {
      throw ApiError.notFound("Chapter not found.");
    }
    return { chapterId: chapter.id, novelId: null };
  }

  const novel = await prisma.novel.findUnique({
    where: { id: target.novelId },
    select: { id: true, visibility: true, deletedAt: true },
  });
  if (!novel || novel.deletedAt || novel.visibility === "PRIVATE") {
    throw ApiError.notFound("Novel not found.");
  }
  return { chapterId: null, novelId: novel.id };
}

async function resolveParent(
  parentId: string,
  columns: { chapterId: string | null; novelId: string | null },
) {
  const parent = await prisma.comment.findUnique({
    where: { id: parentId },
    select: {
      id: true,
      chapterId: true,
      novelId: true,
      parentId: true,
      status: true,
      deletedAt: true,
    },
  });
  const matches =
    parent &&
    !parent.deletedAt &&
    parent.status === "VISIBLE" &&
    parent.parentId === null &&
    parent.chapterId === columns.chapterId &&
    parent.novelId === columns.novelId;
  if (!matches) {
    throw ApiError.badRequest("The comment you are replying to is no longer available.");
  }
  return parent;
}

/** Novel-level (page) comment count denormalized onto Novel.commentCount. */
export async function recomputeNovelCommentCount(novelId: string): Promise<void> {
  const count = await prisma.comment.count({
    where: { novelId, chapterId: null, ...visibleContentWhere() },
  });
  await prisma.novel.update({ where: { id: novelId }, data: { commentCount: count } });
}

export async function listComments(
  target: CommentTarget,
  query: CommentListQuery,
  user: CurrentUser | null,
): Promise<CommentPageDTO> {
  const columns = await resolveCommentTarget(target);
  const visibility = commentVisibilityWhere(user);
  const rootWhere: Prisma.CommentWhereInput = {
    ...columns,
    parentId: null,
    ...visibility,
  };

  const [roots, totalCount, rootCount] = await Promise.all([
    prisma.comment.findMany({
      where: rootWhere,
      orderBy: { createdAt: "asc" },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      include: { user: { select: userSelect } },
    }),
    prisma.comment.count({ where: { ...columns, ...visibility } }),
    prisma.comment.count({ where: rootWhere }),
  ]);

  const rootIds = roots.map((row) => row.id);
  const replyRows = rootIds.length
    ? await prisma.comment.findMany({
        where: { parentId: { in: rootIds }, ...visibility },
        orderBy: { createdAt: "asc" },
        include: { user: { select: userSelect } },
      })
    : [];

  const repliesByParent = new Map<string, CommentRow[]>();
  for (const row of replyRows) {
    if (!row.parentId) continue;
    const bucket = repliesByParent.get(row.parentId) ?? [];
    bucket.push(row);
    repliesByParent.set(row.parentId, bucket);
  }

  return {
    items: roots.map((row) =>
      mapComment(
        row,
        user?.id,
        (repliesByParent.get(row.id) ?? []).map((reply) => mapComment(reply, user?.id)),
      ),
    ),
    meta: paginationMeta(query.page, query.pageSize, rootCount),
    totalCount,
    viewerId: user?.id ?? null,
    canReply: !!user,
    canModerate: canModerate(user),
  };
}

/** Header count without loading rows (used by server pages). */
export async function countComments(target: CommentTarget): Promise<number> {
  const columns = await resolveCommentTarget(target);
  return prisma.comment.count({ where: { ...columns, ...visibleContentWhere() } });
}

export async function createComment(
  target: CommentTarget,
  user: CurrentUser,
  input: CommentCreateInput,
): Promise<CommentDTO> {
  const columns = await resolveCommentTarget(target);
  if (input.parentId) await resolveParent(input.parentId, columns);

  const row = await prisma.comment.create({
    data: {
      ...columns,
      parentId: input.parentId ?? null,
      userId: user.id,
      body: input.body,
      status: "VISIBLE",
    },
    include: { user: { select: userSelect } },
  });

  if (columns.novelId) await recomputeNovelCommentCount(columns.novelId);
  return mapComment(row, user.id);
}

export async function updateComment(
  commentId: string,
  user: CurrentUser,
  body: string,
): Promise<CommentDTO> {
  const row = await prisma.comment.findUnique({
    where: { id: commentId },
    include: { user: { select: userSelect } },
  });
  if (!row || row.deletedAt) throw ApiError.notFound("Comment not found.");
  if (!canEditContent(user, row)) {
    throw ApiError.forbidden("You can only edit your own comments.");
  }
  // A hidden comment stays hidden after editing — edits never restore visibility.
  const updated = await prisma.comment.update({
    where: { id: row.id },
    data: { body },
    include: { user: { select: userSelect } },
  });
  return mapComment(updated, user.id);
}

/**
 * Delete a comment: authors remove their own, novel owners moderate discussion
 * on their own work, moderators go through the audited moderation API.
 */
export async function deleteOwnComment(commentId: string, user: CurrentUser): Promise<void> {
  const row = await prisma.comment.findUnique({
    where: { id: commentId },
    select: {
      id: true,
      userId: true,
      status: true,
      deletedAt: true,
      chapterId: true,
      novelId: true,
    },
  });
  if (!row || row.deletedAt) throw ApiError.notFound("Comment not found.");

  let novelOwnerId: string | null = null;
  if (row.chapterId) {
    const chapter = await prisma.chapter.findUnique({
      where: { id: row.chapterId },
      select: { novel: { select: { ownerId: true } } },
    });
    novelOwnerId = chapter?.novel.ownerId ?? null;
  } else if (row.novelId) {
    const novel = await prisma.novel.findUnique({
      where: { id: row.novelId },
      select: { ownerId: true },
    });
    novelOwnerId = novel?.ownerId ?? null;
  }

  if (!canDeleteContent(user, row, novelOwnerId)) {
    throw ApiError.forbidden("You do not have permission to delete this comment.");
  }

  await prisma.comment.update({
    where: { id: row.id },
    data: { status: "REMOVED", deletedAt: new Date() },
  });
  if (row.novelId) await recomputeNovelCommentCount(row.novelId);
}

// ---------------------------------------------------------------------------
// Reports
// ---------------------------------------------------------------------------

async function assertReportTarget(targetType: ReportCreateInput["targetType"], targetId: string) {
  switch (targetType) {
    case "NOVEL": {
      const novel = await prisma.novel.findUnique({
        where: { id: targetId },
        select: { id: true, deletedAt: true },
      });
      if (!novel || novel.deletedAt) throw ApiError.notFound("Novel not found.");
      return;
    }
    case "CHAPTER": {
      const chapter = await prisma.chapter.findUnique({
        where: { id: targetId },
        select: { id: true, deletedAt: true },
      });
      if (!chapter || chapter.deletedAt) throw ApiError.notFound("Chapter not found.");
      return;
    }
    case "REVIEW": {
      const review = await prisma.review.findUnique({
        where: { id: targetId },
        select: { id: true, deletedAt: true },
      });
      if (!review || review.deletedAt) throw ApiError.notFound("Review not found.");
      return;
    }
    case "COMMENT": {
      const comment = await prisma.comment.findUnique({
        where: { id: targetId },
        select: { id: true, deletedAt: true },
      });
      if (!comment || comment.deletedAt) throw ApiError.notFound("Comment not found.");
      return;
    }
    case "USER": {
      const target = await prisma.user.findUnique({
        where: { id: targetId },
        select: { id: true, deletedAt: true },
      });
      if (!target || target.deletedAt) throw ApiError.notFound("User not found.");
      return;
    }
    case "TRANSLATION": {
      const translation = await prisma.translation.findUnique({
        where: { id: targetId },
        select: { id: true },
      });
      if (!translation) throw ApiError.notFound("Translation not found.");
      return;
    }
  }
}

/** File a report. One open report per reporter + target (409 on duplicates). */
export async function createReport(
  user: CurrentUser,
  input: ReportCreateInput,
): Promise<{ id: string; status: string }> {
  if (input.targetType === "USER" && input.targetId === user.id) {
    throw ApiError.badRequest("You cannot report yourself.");
  }
  await assertReportTarget(input.targetType, input.targetId);

  const duplicate = await prisma.report.findFirst({
    where: {
      reporterId: user.id,
      targetType: input.targetType,
      targetId: input.targetId,
      status: { in: ["OPEN", "REVIEWING"] },
    },
    select: { id: true },
  });
  if (duplicate) {
    throw ApiError.conflict("You already have an open report for this content.");
  }

  const report = await prisma.report.create({
    data: {
      reporterId: user.id,
      targetType: input.targetType,
      targetId: input.targetId,
      reason: input.reason,
      details: input.details ?? null,
      status: "OPEN",
    },
    select: { id: true, status: true },
  });
  return report;
}
