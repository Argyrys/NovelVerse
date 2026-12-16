import { ApiError } from "@/server/api/http";

/**
 * Translation workflow — a pure state machine over `TranslationStatus`.
 *
 * Chapter translations move through:
 *   (missing) --save--> DRAFT --submit--> IN_REVIEW --approve--> APPROVED --publish--> PUBLISHED
 *                    \--withdraw--> DRAFT       \--reject--> REJECTED --save--> DRAFT
 *   APPROVED|PUBLISHED --reopen--> DRAFT (edits require re-review)
 *
 * The project-level status is derived from its chapter rows (see
 * `deriveTranslationStatus`), mirroring how `recomputeNovelStats` keeps
 * novel counters consistent.
 */

export type TranslationStatusValue =
  | "DRAFT"
  | "IN_PROGRESS"
  | "IN_REVIEW"
  | "APPROVED"
  | "PUBLISHED"
  | "REJECTED";

export type SaveAction = "save";
export type WorkflowAction =
  | "submit"
  | "withdraw"
  | "approve"
  | "reject"
  | "publish"
  | "unpublish"
  | "reopen";
export type ChapterTranslationAction = SaveAction | WorkflowAction;

type Rule = { from: Array<TranslationStatusValue | null>; to: TranslationStatusValue };

const TRANSITIONS: Record<ChapterTranslationAction, Rule> = {
  save: { from: [null, "DRAFT", "IN_PROGRESS", "REJECTED"], to: "DRAFT" },
  submit: { from: ["DRAFT", "IN_PROGRESS", "REJECTED"], to: "IN_REVIEW" },
  withdraw: { from: ["IN_REVIEW"], to: "DRAFT" },
  approve: { from: ["IN_REVIEW"], to: "APPROVED" },
  reject: { from: ["IN_REVIEW"], to: "REJECTED" },
  publish: { from: ["APPROVED"], to: "PUBLISHED" },
  unpublish: { from: ["PUBLISHED"], to: "APPROVED" },
  reopen: { from: ["APPROVED", "PUBLISHED"], to: "DRAFT" },
};

const HINTS: Partial<Record<TranslationStatusValue, string>> = {
  IN_REVIEW: "It is waiting for review — withdraw it first.",
  APPROVED: "It is approved — reopen it for edits first.",
  PUBLISHED: "It is published — unpublish or reopen it first.",
};

/**
 * Next status for an action, or a 409 conflict when the transition is not
 * allowed from the current status (`null` = no translation row yet).
 */
export function nextChapterTranslationStatus(
  current: TranslationStatusValue | null,
  action: ChapterTranslationAction,
): TranslationStatusValue {
  const rule = TRANSITIONS[action];
  if (!rule.from.includes(current)) {
    const hint = current && HINTS[current] ? ` ${HINTS[current]}` : "";
    const state = current ?? "missing";
    throw ApiError.conflict(`Cannot ${action} a chapter translation that is ${state}.${hint}`);
  }
  return rule.to;
}

/** True when a translator may edit the content of a row in this status. */
export function canEditInStatus(status: TranslationStatusValue | null): boolean {
  return status === null || status === "DRAFT" || status === "IN_PROGRESS" || status === "REJECTED";
}

/**
 * Project status derived from its chapter rows:
 * nothing started → DRAFT, all rejected → REJECTED, otherwise the highest
 * progress reached (PUBLISHED > APPROVED > IN_REVIEW > IN_PROGRESS).
 */
export function deriveTranslationStatus(
  statuses: TranslationStatusValue[],
): TranslationStatusValue {
  if (statuses.length === 0) return "DRAFT";
  if (statuses.every((status) => status === "REJECTED")) return "REJECTED";
  if (statuses.includes("PUBLISHED")) return "PUBLISHED";
  if (statuses.includes("APPROVED")) return "APPROVED";
  if (statuses.includes("IN_REVIEW")) return "IN_REVIEW";
  return "IN_PROGRESS";
}

export type TranslationStats = {
  total: number;
  draft: number;
  inReview: number;
  approved: number;
  published: number;
  rejected: number;
};

/** Per-status counters used by list/detail DTOs and progress bars. */
export function translationStats(statuses: TranslationStatusValue[]): TranslationStats {
  const count = (status: TranslationStatusValue) =>
    statuses.filter((entry) => entry === status).length;
  return {
    total: statuses.length,
    draft: count("DRAFT") + count("IN_PROGRESS"),
    inReview: count("IN_REVIEW"),
    approved: count("APPROVED"),
    published: count("PUBLISHED"),
    rejected: count("REJECTED"),
  };
}

/** 0–100 completion (published chapters ÷ total chapters). */
export function translationProgress(stats: TranslationStats): number {
  if (stats.total === 0) return 0;
  return Math.round((stats.published / stats.total) * 100);
}
