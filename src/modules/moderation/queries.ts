import type { Prisma, ReportTarget } from "@prisma/client";
import { ApiError, paginationMeta } from "@/server/api/http";
import { prisma } from "@/server/db/prisma";
import type { CurrentUser } from "@/modules/auth/session";
import { recomputeNovelCommentCount, recomputeNovelRating } from "@/modules/community/queries";
import {
  allowsModerationOn,
  allowsUserModeration,
  moderationContentEffect,
  nextReportStatus,
  type ModerationContentAction,
} from "./workflow";
import type {
  ModerationActionInput,
  ModerationActionListQuery,
  ReportListQuery,
  ReportStatusActionInput,
} from "./schema";
import type { ModerationUserAction } from "./workflow";
import type {
  ModerationActionDTO,
  ModerationStatsDTO,
  ReportDTO,
  ReportQueueDTO,
  ReportTargetPreviewDTO,
} from "./types";

const userSelect = { id: true, name: true, image: true, username: true } as const;

function excerpt(text: string, max = 140): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
}

function previewKey(type: string, id: string): string {
  return `${type}:${id}`;
}

/**
 * Batch-load a display preview (label + link) for every reported target,
 * grouped by target type so each type costs exactly one query.
 */
async function buildTargetPreviews(
  rows: Array<{ targetType: string; targetId: string }>,
): Promise<Map<string, ReportTargetPreviewDTO>> {
  const byType = new Map<string, Set<string>>();
  for (const row of rows) {
    const bucket = byType.get(row.targetType) ?? new Set<string>();
    bucket.add(row.targetId);
    byType.set(row.targetType, bucket);
  }

  const map = new Map<string, ReportTargetPreviewDTO>();
  const add = (type: string, id: string, preview: ReportTargetPreviewDTO) =>
    map.set(previewKey(type, id), preview);

  for (const [type, ids] of byType) {
    const idList = [...ids];
    switch (type as ReportTarget) {
      case "NOVEL": {
        const novels = await prisma.novel.findMany({
          where: { id: { in: idList } },
          select: { id: true, title: true, slug: true, deletedAt: true },
        });
        for (const novel of novels) {
          add(type, novel.id, {
            type,
            id: novel.id,
            label: novel.title,
            href: `/novels/${novel.slug}`,
            unavailable: !!novel.deletedAt,
          });
        }
        break;
      }
      case "CHAPTER": {
        const chapters = await prisma.chapter.findMany({
          where: { id: { in: idList } },
          select: { id: true, title: true, number: true, deletedAt: true },
        });
        for (const chapter of chapters) {
          add(type, chapter.id, {
            type,
            id: chapter.id,
            label: `Ch. ${chapter.number} — ${chapter.title}`,
            href: `/read/${chapter.id}`,
            unavailable: !!chapter.deletedAt,
          });
        }
        break;
      }
      case "REVIEW": {
        const reviews = await prisma.review.findMany({
          where: { id: { in: idList } },
          select: {
            id: true,
            rating: true,
            title: true,
            body: true,
            status: true,
            deletedAt: true,
            user: { select: { name: true } },
            novel: { select: { slug: true } },
          },
        });
        for (const review of reviews) {
          add(type, review.id, {
            type,
            id: review.id,
            label: `${review.rating}★ by ${review.user.name} — ${excerpt(review.body ?? review.title ?? "(no text)")}`,
            href: `/novels/${review.novel.slug}`,
            unavailable: review.status !== "VISIBLE" || !!review.deletedAt,
          });
        }
        break;
      }
      case "COMMENT": {
        const comments = await prisma.comment.findMany({
          where: { id: { in: idList } },
          select: {
            id: true,
            body: true,
            status: true,
            deletedAt: true,
            chapterId: true,
            user: { select: { name: true } },
            novel: { select: { slug: true } },
            chapter: { select: { novel: { select: { slug: true } } } },
          },
        });
        for (const comment of comments) {
          add(type, comment.id, {
            type,
            id: comment.id,
            label: `${excerpt(comment.body)} — ${comment.user.name}`,
            href: comment.chapterId
              ? `/read/${comment.chapterId}`
              : comment.novel
                ? `/novels/${comment.novel.slug}`
                : null,
            unavailable: comment.status !== "VISIBLE" || !!comment.deletedAt,
          });
        }
        break;
      }
      case "USER": {
        const users = await prisma.user.findMany({
          where: { id: { in: idList } },
          select: { id: true, name: true, deletedAt: true },
        });
        for (const target of users) {
          add(type, target.id, {
            type,
            id: target.id,
            label: target.name,
            href: null,
            unavailable: !!target.deletedAt,
          });
        }
        break;
      }
      case "TRANSLATION": {
        const translations = await prisma.translation.findMany({
          where: { id: { in: idList } },
          select: { id: true, title: true },
        });
        for (const translation of translations) {
          add(type, translation.id, {
            type,
            id: translation.id,
            label: translation.title,
            href: `/translate/${translation.id}`,
          });
        }
        break;
      }
    }
  }
  return map;
}

// ---------------------------------------------------------------------------
// Stats + queue
// ---------------------------------------------------------------------------

export async function getModerationStats(): Promise<ModerationStatsDTO> {
  const [open, reviewing, resolved, dismissed, hiddenComments, hiddenReviews] = await Promise.all([
    prisma.report.count({ where: { status: "OPEN" } }),
    prisma.report.count({ where: { status: "REVIEWING" } }),
    prisma.report.count({ where: { status: "RESOLVED" } }),
    prisma.report.count({ where: { status: "DISMISSED" } }),
    prisma.comment.count({ where: { status: "HIDDEN", deletedAt: null } }),
    prisma.review.count({ where: { status: "HIDDEN", deletedAt: null } }),
  ]);
  return { open, reviewing, resolved, dismissed, hiddenContent: hiddenComments + hiddenReviews };
}

export async function listReports(query: ReportListQuery): Promise<ReportQueueDTO> {
  const where: Prisma.ReportWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.targetType ? { targetType: query.targetType } : {}),
  };

  const [rows, total, stats] = await Promise.all([
    prisma.report.findMany({
      where,
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      include: {
        reporter: { select: userSelect },
        assignedTo: { select: userSelect },
      },
    }),
    prisma.report.count({ where }),
    getModerationStats(),
  ]);

  const previews = await buildTargetPreviews(rows);
  const items: ReportDTO[] = rows.map((row) => ({
    id: row.id,
    targetType: row.targetType,
    targetId: row.targetId,
    reason: row.reason,
    details: row.details,
    status: row.status,
    resolution: row.resolution,
    assignedTo: row.assignedTo,
    reporter: row.reporter,
    target: previews.get(previewKey(row.targetType, row.targetId)) ?? null,
    createdAt: row.createdAt,
    resolvedAt: row.resolvedAt,
  }));

  return { items, meta: paginationMeta(query.page, query.pageSize, total), stats };
}

// ---------------------------------------------------------------------------
// Report transitions
// ---------------------------------------------------------------------------

export async function updateReportStatus(
  reportId: string,
  user: CurrentUser,
  input: ReportStatusActionInput,
): Promise<{ report: ReportDTO; notificationSent: boolean }> {
  const row = await prisma.report.findUnique({ where: { id: reportId } });
  if (!row) throw ApiError.notFound("Report not found.");

  // Throws 409 when the move is invalid for the current status.
  const status = nextReportStatus(row.status, input.action);

  const data: Prisma.ReportUpdateInput = { status };
  if (input.action === "start") data.assignedTo = { connect: { id: user.id } };
  if (input.action === "resolve" || input.action === "dismiss") {
    data.assignedTo = { connect: { id: user.id } };
    data.resolvedAt = new Date();
    data.resolution = input.resolution ?? null;
  }
  if (input.action === "reopen") {
    data.assignedTo = { disconnect: true };
    data.resolvedAt = null;
    data.resolution = null;
  }

  const updated = await prisma.report.update({
    where: { id: row.id },
    data,
    include: {
      reporter: { select: userSelect },
      assignedTo: { select: userSelect },
    },
  });

  // Tell the reporter their report was handled.
  let notificationSent = false;
  if (input.action === "resolve" && row.reporterId && row.reporterId !== user.id) {
    const previews = await buildTargetPreviews([row]);
    const preview = previews.get(previewKey(row.targetType, row.targetId));
    await prisma.notification.create({
      data: {
        userId: row.reporterId,
        type: "REPORT_RESOLVED",
        title: "Your report has been resolved",
        body: input.resolution ?? "Thank you for helping keep NovelVerse safe.",
        href: preview?.href ?? null,
      },
    });
    notificationSent = true;
  }

  await prisma.auditLog.create({
    data: {
      actorId: user.id,
      action: `report.${input.action}`,
      targetType: "REPORT",
      targetId: row.id,
      metadata: { status, resolution: input.resolution ?? null },
    },
  });

  const previews = await buildTargetPreviews([updated]);
  return {
    report: {
      id: updated.id,
      targetType: updated.targetType,
      targetId: updated.targetId,
      reason: updated.reason,
      details: updated.details,
      status: updated.status,
      resolution: updated.resolution,
      assignedTo: updated.assignedTo,
      reporter: updated.reporter,
      target: previews.get(previewKey(updated.targetType, updated.targetId)) ?? null,
      createdAt: updated.createdAt,
      resolvedAt: updated.resolvedAt,
    },
    notificationSent,
  };
}

// ---------------------------------------------------------------------------
// Moderation actions
// ---------------------------------------------------------------------------

function actionDTO(
  row: {
    id: string;
    action: string;
    targetType: string;
    targetId: string;
    reason: string | null;
    notes: string | null;
    createdAt: Date;
    moderator: { id: string; name: string; image: string | null; username: string | null };
  },
  target: ReportTargetPreviewDTO | null,
): ModerationActionDTO {
  return {
    id: row.id,
    action: row.action,
    targetType: row.targetType,
    targetId: row.targetId,
    reason: row.reason,
    notes: row.notes,
    moderator: row.moderator,
    target,
    createdAt: row.createdAt,
  };
}

async function audit(
  user: CurrentUser,
  action: string,
  targetType: string,
  targetId: string,
  input: { reason?: string; notes?: string },
) {
  await prisma.auditLog.create({
    data: {
      actorId: user.id,
      action: `moderation.${action.toLowerCase()}`,
      targetType,
      targetId,
      metadata: { reason: input.reason ?? null, notes: input.notes ?? null },
    },
  });
}

/**
 * Hide/delete/restore review & comment content, or warn/ban/unban a user.
 * Every action writes a ModerationAction row plus an AuditLog entry; content
 * actions also keep the denormalized novel rating/comment counts consistent,
 * and bans revoke every active session immediately.
 */
export async function applyModerationAction(
  user: CurrentUser,
  input: ModerationActionInput,
): Promise<{ action: ModerationActionDTO }> {
  if (input.targetType === "USER") {
    const action = input.action as ModerationUserAction;
    const target = await prisma.user.findUnique({
      where: { id: input.targetId },
      select: { id: true, name: true, status: true, deletedAt: true },
    });
    if (!target || target.deletedAt) throw ApiError.notFound("User not found.");
    if (target.id === user.id) {
      throw ApiError.badRequest(
        action === "WARN" ? "You cannot warn yourself." : "You cannot change your own account status.",
      );
    }
    if (!allowsUserModeration(target.status, action)) {
      throw ApiError.conflict(
        action === "BAN"
          ? "This account is already banned."
          : "This account is not suspended.",
      );
    }

    // BAN/UNBAN flip the account status and cut existing sessions so the
    // change takes effect without waiting for the cookie to expire.
    if (action === "BAN" || action === "UNBAN") {
      await prisma.user.update({
        where: { id: target.id },
        data:
          action === "BAN"
            ? { status: "SUSPENDED", bannedAt: new Date() }
            : { status: "ACTIVE", bannedAt: null },
      });
      if (action === "BAN") await prisma.session.deleteMany({ where: { userId: target.id } });
    }

    const row = await prisma.moderationAction.create({
      data: {
        moderatorId: user.id,
        targetType: "USER",
        targetId: target.id,
        action,
        reason: input.reason ?? null,
        notes: input.notes ?? null,
      },
      include: { moderator: { select: userSelect } },
    });
    await prisma.notification.create({
      data: {
        userId: target.id,
        type: "SYSTEM",
        title:
          action === "BAN"
            ? "Your account has been suspended"
            : action === "UNBAN"
              ? "Your account has been reinstated"
              : "Warning from the moderation team",
        body: input.reason ?? "Please review the community guidelines.",
        href: null,
      },
    });
    await audit(user, action, "USER", target.id, input);
    return {
      action: actionDTO(row, { type: "USER", id: target.id, label: target.name, href: null }),
    };
  }

  // Content actions -------------------------------------------------------
  const action = input.action as ModerationContentAction;
  const isReview = input.targetType === "REVIEW";

  const row = isReview
    ? await prisma.review.findUnique({
        where: { id: input.targetId },
        select: { id: true, userId: true, status: true, deletedAt: true, novelId: true },
      })
    : await prisma.comment.findUnique({
        where: { id: input.targetId },
        select: {
          id: true,
          userId: true,
          status: true,
          deletedAt: true,
          novelId: true,
          chapterId: true,
        },
      });

  if (!row || row.deletedAt) {
    throw ApiError.notFound(isReview ? "Review not found." : "Comment not found.");
  }
  if (!allowsModerationOn(row.status, action)) {
    throw ApiError.conflict(
      row.status === "REMOVED"
        ? "This content is already removed. Use RESTORE to bring it back."
        : row.status === "HIDDEN"
          ? "This content is already hidden."
          : "This content is already visible.",
    );
  }

  const effect = moderationContentEffect(action);
  if (isReview) {
    const updated = await prisma.review.update({
      where: { id: row.id },
      data: effect,
      select: { id: true, novelId: true },
    });
    await recomputeNovelRating(updated.novelId);
  } else {
    const updated = await prisma.comment.update({
      where: { id: row.id },
      data: effect,
      select: { id: true, novelId: true, chapterId: true },
    });
    // Visibility changed → keep denormalized counters honest.
    let commentNovelId = updated.novelId;
    if (!commentNovelId && updated.chapterId) {
      const chapter = await prisma.chapter.findUnique({
        where: { id: updated.chapterId },
        select: { novelId: true },
      });
      commentNovelId = chapter?.novelId ?? null;
    }
    if (commentNovelId) await recomputeNovelCommentCount(commentNovelId);
  }

  const actionRow = await prisma.moderationAction.create({
    data: {
      moderatorId: user.id,
      targetType: input.targetType,
      targetId: input.targetId,
      action,
      reason: input.reason ?? null,
      notes: input.notes ?? null,
    },
    include: { moderator: { select: userSelect } },
  });
  await audit(user, action, input.targetType, input.targetId, input);

  const previews = await buildTargetPreviews([{ targetType: input.targetType, targetId: input.targetId }]);
  return {
    action: actionDTO(
      actionRow,
      previews.get(previewKey(input.targetType, input.targetId)) ?? null,
    ),
  };
}

// ---------------------------------------------------------------------------
// Action history
// ---------------------------------------------------------------------------

export async function listModerationActions(
  query: ModerationActionListQuery,
): Promise<{ items: ModerationActionDTO[]; meta: ReturnType<typeof paginationMeta> }> {
  const [rows, total] = await Promise.all([
    prisma.moderationAction.findMany({
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      include: { moderator: { select: userSelect } },
    }),
    prisma.moderationAction.count(),
  ]);

  const previews = await buildTargetPreviews(rows);
  return {
    items: rows.map((row) =>
      actionDTO(row, previews.get(previewKey(row.targetType, row.targetId)) ?? null),
    ),
    meta: paginationMeta(query.page, query.pageSize, total),
  };
}
