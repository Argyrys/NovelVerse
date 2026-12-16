import type { CurrentUser } from "@/modules/auth/session";
import { userHasPermission } from "@/modules/auth/permissions";

/** Access rules for reviews and comments. */

/** Moderators and admins may hide/remove/restore any review or comment. */
export function canModerate(user: CurrentUser | null): boolean {
  return !!user && userHasPermission(user, "comment:moderate");
}

/** Only a reviewer may handle reports. */
export function canHandleReports(user: CurrentUser | null): boolean {
  return !!user && userHasPermission(user, "report:handle");
}

/** You may write a review unless you own the novel (self-reviews blocked). */
export function canReviewNovel(
  user: CurrentUser | null,
  novel: { ownerId: string | null },
): boolean {
  if (!user) return false;
  if (novel.ownerId && (user.authorId === novel.ownerId || user.id === novel.ownerId)) return false;
  return true;
}

/** Authors/comments: editing is limited to the author while not removed. */
export function canEditContent(
  user: CurrentUser | null,
  content: { userId: string; status: string },
): boolean {
  if (!user) return false;
  return user.id === content.userId && content.status !== "REMOVED";
}

/**
 * Deletion: the author any time; the novel's owner may moderate discussion on
 * their own work. Moderators go through the audited moderation API instead.
 */
export function canDeleteContent(
  user: CurrentUser | null,
  content: { userId: string; status: string },
  novelOwnerId: string | null = null,
): boolean {
  if (!user) return false;
  if (content.status === "REMOVED") return false;
  if (content.userId === user.id) return true;
  return (
    !!novelOwnerId && (user.authorId === novelOwnerId || user.id === novelOwnerId)
  );
}

/** Public queries only ever see VISIBLE, non-deleted rows. */
export function visibleContentWhere() {
  return { status: "VISIBLE", deletedAt: null };
}
