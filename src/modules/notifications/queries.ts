import type { Prisma } from "@prisma/client";
import { ApiError, paginationMeta } from "@/server/api/http";
import { prisma } from "@/server/db/prisma";
import type { NotificationListQuery } from "./schema";
import type { NotificationDTO, NotificationPageDTO } from "./types";

/**
 * Notification feed queries (per-user, server-side only).
 *
 * Rows are written by domain events (report resolution, moderation warnings,
 * translation decisions, chapter publishes). Reads are always scoped to the
 * caller — there is no way to fetch another user's notifications.
 */

const select = {
  id: true,
  type: true,
  title: true,
  body: true,
  href: true,
  readAt: true,
  createdAt: true,
} satisfies Prisma.NotificationSelect;

function toDTO(row: {
  id: string;
  type: string;
  title: string;
  body: string | null;
  href: string | null;
  readAt: Date | null;
  createdAt: Date;
}): NotificationDTO {
  return { ...row };
}

export async function listNotifications(
  userId: string,
  query: NotificationListQuery,
): Promise<NotificationPageDTO> {
  const where: Prisma.NotificationWhereInput = {
    userId,
    ...(query.unread ? { readAt: null } : {}),
  };

  const [total, unreadCount, rows] = await Promise.all([
    prisma.notification.count({ where }),
    prisma.notification.count({ where: { userId, readAt: null } }),
    prisma.notification.findMany({
      where,
      select,
      orderBy: { createdAt: "desc" },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
    }),
  ]);

  return {
    items: rows.map(toDTO),
    meta: paginationMeta(query.page, query.pageSize, total),
    unreadCount,
  };
}

/** Mark one notification read/unread (404 when it isn't the caller's). */
export async function markNotificationRead(
  userId: string,
  id: string,
  read: boolean,
): Promise<NotificationDTO> {
  const existing = await prisma.notification.findFirst({
    where: { id, userId },
    select: { id: true },
  });
  if (!existing) throw ApiError.notFound("Notification not found.");

  const row = await prisma.notification.update({
    where: { id },
    data: { readAt: read ? new Date() : null },
    select,
  });
  return toDTO(row);
}

/** Mark every unread notification of the caller as read. */
export async function markAllNotificationsRead(userId: string): Promise<number> {
  const result = await prisma.notification.updateMany({
    where: { userId, readAt: null },
    data: { readAt: new Date() },
  });
  return result.count;
}
