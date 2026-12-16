import { ApiError } from "@/server/api/http";
import type { ReportStatus } from "@prisma/client";

/**
 * Pure moderation logic: report queue transitions and the content effect of a
 * moderation action. Kept free of I/O so the rules are unit-testable.
 */

export type ReportStatusAction = "start" | "resolve" | "dismiss" | "reopen";

const REPORT_TRANSITIONS: Record<ReportStatusAction, { from: ReportStatus[]; to: ReportStatus }> = {
  start: { from: ["OPEN"], to: "REVIEWING" },
  resolve: { from: ["OPEN", "REVIEWING"], to: "RESOLVED" },
  dismiss: { from: ["OPEN", "REVIEWING"], to: "DISMISSED" },
  reopen: { from: ["RESOLVED", "DISMISSED"], to: "OPEN" },
};

/** Move a report through the queue. Throws 409 when the move is not allowed. */
export function nextReportStatus(current: ReportStatus, action: ReportStatusAction): ReportStatus {
  const transition = REPORT_TRANSITIONS[action];
  if (!transition || !transition.from.includes(current)) {
    throw ApiError.conflict(
      `A report in “${current}” state cannot be ${action === "start" ? "started" : `${action}d`}.`,
    );
  }
  return transition.to;
}

export type ModerationContentAction = "HIDE" | "DELETE" | "RESTORE";

/**
 * Row changes a content moderation action applies to a Comment/Review.
 * HIDE is reversible; DELETE removes the row from public queries but stays
 * restorable; RESTORE brings hidden/removed content back to VISIBLE.
 * Returns null for actions that touch no content (e.g. WARN).
 */
export function moderationContentEffect(action: ModerationContentAction) {
  switch (action) {
    case "HIDE":
      return { status: "HIDDEN" as const };
    case "DELETE":
      return { status: "REMOVED" as const, deletedAt: new Date() };
    case "RESTORE":
      return { status: "VISIBLE" as const, deletedAt: null };
  }
}

/** Moderation is a state machine: HIDE only from VISIBLE, RESTORE only from
 *  hidden/removed, DELETE never on already-removed rows (409 otherwise). */
export function allowsModerationOn(status: string, action: ModerationContentAction): boolean {
  switch (action) {
    case "HIDE":
      return status === "VISIBLE";
    case "RESTORE":
      return status !== "VISIBLE";
    case "DELETE":
      return status !== "REMOVED";
  }
}

export type ModerationUserAction = "WARN" | "BAN" | "UNBAN";

/**
 * Account-level moderation: a ban only makes sense on an active account and
 * an unban only on a suspended one (409 otherwise). WARN is always allowed.
 */
export function allowsUserModeration(status: string, action: ModerationUserAction): boolean {
  switch (action) {
    case "WARN":
      return true;
    case "BAN":
      return status === "ACTIVE";
    case "UNBAN":
      return status === "SUSPENDED";
  }
}
