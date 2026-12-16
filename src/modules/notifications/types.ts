import type { PaginationMeta } from "@/server/api/http";

/** DTOs for the notification feed. */

export type NotificationDTO = {
  id: string;
  type: string;
  title: string;
  body: string | null;
  href: string | null;
  readAt: Date | null;
  createdAt: Date;
};

export type NotificationPageDTO = {
  items: NotificationDTO[];
  meta: PaginationMeta;
  unreadCount: number;
};
