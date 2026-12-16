import { describe, expect, it } from "vitest";
import type { ReportStatus } from "@prisma/client";
import { ApiError } from "@/server/api/http";
import {
  commentCreateSchema,
  commentListQuerySchema,
  commentUpdateSchema,
  reportCreateSchema,
  reviewUpsertSchema,
} from "@/modules/community/schema";
import {
  allowsModerationOn,
  moderationContentEffect,
  nextReportStatus,
  type ReportStatusAction,
} from "@/modules/moderation/workflow";
import {
  moderationActionSchema,
  reportListQuerySchema,
  reportStatusActionSchema,
} from "@/modules/moderation/schema";
import {
  canDeleteContent,
  canEditContent,
  canHandleReports,
  canModerate,
  canReviewNovel,
  visibleContentWhere,
} from "@/modules/community/permissions";
import type { CurrentUser } from "@/modules/auth/session";

const reader = { id: "u-reader", authorId: null, role: "READER" } as unknown as CurrentUser;
const author = { id: "u-author", authorId: "author-1", role: "AUTHOR" } as unknown as CurrentUser;
const otherAuthor = { id: "u-author-2", authorId: "author-2", role: "AUTHOR" } as unknown as CurrentUser;
const moderator = { id: "u-mod", authorId: null, role: "MODERATOR" } as unknown as CurrentUser;
const admin = { id: "u-admin", authorId: null, role: "ADMIN" } as unknown as CurrentUser;

const UUID = "3f9c1c1e-0000-4000-8000-000000000001";

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

describe("community schemas", () => {
  it("bounds review ratings to 1–5 and trims text", () => {
    expect(reviewUpsertSchema.parse({ rating: 5 })).toEqual({ rating: 5, title: undefined, body: undefined });
    expect(reviewUpsertSchema.safeParse({ rating: 0 }).success).toBe(false);
    expect(reviewUpsertSchema.safeParse({ rating: 6 }).success).toBe(false);
    expect(reviewUpsertSchema.safeParse({ rating: 3.5 }).success).toBe(false);
    expect(reviewUpsertSchema.safeParse({ rating: "4" }).success).toBe(true); // query/form strings
    expect(reviewUpsertSchema.parse({ rating: 3, title: "  Great  " }).title).toBe("Great");
  });

  it("requires non-empty comment bodies", () => {
    expect(commentCreateSchema.safeParse({ body: "" }).success).toBe(false);
    expect(commentCreateSchema.safeParse({ body: "   " }).success).toBe(false);
    expect(commentCreateSchema.safeParse({ body: "Nice chapter!" }).success).toBe(true);
    expect(commentCreateSchema.safeParse({ body: "x".repeat(2001) }).success).toBe(false);
    expect(commentCreateSchema.safeParse({ body: "hi", parentId: "nope" }).success).toBe(false);
    expect(commentCreateSchema.safeParse({ body: "hi", parentId: UUID }).success).toBe(true);
    expect(commentUpdateSchema.parse({ body: " edited " }).body).toBe("edited");
  });

  it("requires details only for the “other” report reason", () => {
    const base = { targetType: "COMMENT", targetId: UUID, reason: "spam" };
    expect(reportCreateSchema.safeParse(base).success).toBe(true);
    expect(reportCreateSchema.safeParse({ ...base, reason: "other" }).success).toBe(false);
    expect(
      reportCreateSchema.safeParse({ ...base, reason: "other", details: "Off-topic spam." }).success,
    ).toBe(true);
    expect(reportCreateSchema.safeParse({ ...base, reason: "copyright" }).success).toBe(true);
    expect(reportCreateSchema.safeParse({ ...base, reason: "not-a-reason" }).success).toBe(false);
    expect(reportCreateSchema.safeParse({ ...base, targetType: "STORY" }).success).toBe(false);
    // ids are opaque: Prisma uuids and Better Auth's non-UUID user ids both pass
    expect(reportCreateSchema.safeParse({ ...base, targetId: "x" }).success).toBe(false);
    expect(reportCreateSchema.safeParse({ ...base, targetId: "4SgEkAZWwtXWN2dzLa8f21bsVQTStoNH" }).success).toBe(true);
    expect(reportCreateSchema.safeParse({ ...base, details: "x".repeat(1001) }).success).toBe(false);
  });

  it("coerces and caps list queries", () => {
    expect(commentListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(commentListQuerySchema.parse({ page: "3", pageSize: "10" })).toEqual({ page: 3, pageSize: 10 });
    expect(commentListQuerySchema.safeParse({ page: "0" }).success).toBe(false);
    expect(commentListQuerySchema.safeParse({ pageSize: "51" }).success).toBe(false);
    expect(reportListQuerySchema.parse({ status: "OPEN" }).status).toBe("OPEN");
    expect(reportListQuerySchema.safeParse({ status: "NOPE" }).success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Report queue state machine
// ---------------------------------------------------------------------------

describe("report status transitions", () => {
  const allowed: Array<[ReportStatus, ReportStatusAction, ReportStatus]> = [
    ["OPEN", "start", "REVIEWING"],
    ["OPEN", "resolve", "RESOLVED"],
    ["OPEN", "dismiss", "DISMISSED"],
    ["REVIEWING", "resolve", "RESOLVED"],
    ["REVIEWING", "dismiss", "DISMISSED"],
    ["RESOLVED", "reopen", "OPEN"],
    ["DISMISSED", "reopen", "OPEN"],
  ];

  const denied: Array<[ReportStatus, ReportStatusAction]> = [
    ["REVIEWING", "start"],
    ["RESOLVED", "start"],
    ["DISMISSED", "start"],
    ["RESOLVED", "resolve"],
    ["DISMISSED", "resolve"],
    ["RESOLVED", "dismiss"],
    ["DISMISSED", "dismiss"],
    ["OPEN", "reopen"],
    ["REVIEWING", "reopen"],
  ];

  it.each(allowed)("%s --%s--> %s", (from, action, to) => {
    expect(nextReportStatus(from, action)).toBe(to);
  });

  it.each(denied)("%s --%s--> 409", (from, action) => {
    try {
      nextReportStatus(from, action);
      throw new Error("expected ApiError");
    } catch (err) {
      expect(err).toBeInstanceOf(ApiError);
      expect((err as ApiError).status).toBe(409);
    }
  });

  it("report actions require a resolution note when closing", () => {
    expect(reportStatusActionSchema.safeParse({ action: "start" }).success).toBe(true);
    expect(reportStatusActionSchema.safeParse({ action: "resolve" }).success).toBe(false);
    expect(reportStatusActionSchema.safeParse({ action: "resolve", resolution: "Hidden." }).success).toBe(true);
    expect(reportStatusActionSchema.safeParse({ action: "dismiss" }).success).toBe(false);
    expect(reportStatusActionSchema.safeParse({ action: "dismiss", resolution: "Not a violation." }).success).toBe(true);
    expect(reportStatusActionSchema.safeParse({ action: "reopen" }).success).toBe(true);
    expect(reportStatusActionSchema.safeParse({ action: "ban" }).success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Moderation effects + action schema
// ---------------------------------------------------------------------------

describe("moderation content effects", () => {
  it("maps hide/delete/restore onto row status", () => {
    expect(moderationContentEffect("HIDE")).toEqual({ status: "HIDDEN" });
    expect(moderationContentEffect("DELETE")).toEqual({ status: "REMOVED", deletedAt: expect.any(Date) });
    expect(moderationContentEffect("RESTORE")).toEqual({ status: "VISIBLE", deletedAt: null });
  });

  it("gates actions on the current row status", () => {
    expect(allowsModerationOn("VISIBLE", "HIDE")).toBe(true);
    expect(allowsModerationOn("HIDDEN", "HIDE")).toBe(false); // already hidden
    expect(allowsModerationOn("REMOVED", "HIDE")).toBe(false);
    expect(allowsModerationOn("VISIBLE", "DELETE")).toBe(true);
    expect(allowsModerationOn("HIDDEN", "DELETE")).toBe(true);
    expect(allowsModerationOn("REMOVED", "DELETE")).toBe(false);
    expect(allowsModerationOn("HIDDEN", "RESTORE")).toBe(true);
    expect(allowsModerationOn("REMOVED", "RESTORE")).toBe(true);
    expect(allowsModerationOn("VISIBLE", "RESTORE")).toBe(false);
  });

  it("warns only users, moderates only content", () => {
    expect(moderationActionSchema.safeParse({ targetType: "COMMENT", targetId: UUID, action: "HIDE" }).success).toBe(true);
    expect(moderationActionSchema.safeParse({ targetType: "REVIEW", targetId: UUID, action: "DELETE" }).success).toBe(true);
    expect(moderationActionSchema.safeParse({ targetType: "COMMENT", targetId: UUID, action: "RESTORE" }).success).toBe(true);
    expect(moderationActionSchema.safeParse({ targetType: "USER", targetId: UUID, action: "HIDE" }).success).toBe(false);
    expect(moderationActionSchema.safeParse({ targetType: "COMMENT", targetId: UUID, action: "WARN" }).success).toBe(false);
    expect(moderationActionSchema.safeParse({ targetType: "USER", targetId: UUID, action: "WARN" }).success).toBe(false);
    expect(
      moderationActionSchema.safeParse({ targetType: "USER", targetId: UUID, action: "WARN", reason: "Spoiler abuse" })
        .success,
    ).toBe(true);
    // Banning lands in a later phase — the API rejects it today.
    expect(moderationActionSchema.safeParse({ targetType: "USER", targetId: UUID, action: "BAN" }).success).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Permissions
// ---------------------------------------------------------------------------

describe("community permissions", () => {
  it("restricts moderation and report handling to staff", () => {
    expect(canModerate(moderator)).toBe(true);
    expect(canModerate(admin)).toBe(true);
    expect(canModerate(author)).toBe(false);
    expect(canModerate(reader)).toBe(false);
    expect(canModerate(null)).toBe(false);

    expect(canHandleReports(moderator)).toBe(true);
    expect(canHandleReports(admin)).toBe(true);
    expect(canHandleReports(reader)).toBe(false);
    expect(canHandleReports(null)).toBe(false);
  });

  it("blocks self-reviews but allows everyone else", () => {
    expect(canReviewNovel(reader, { ownerId: "author-1" })).toBe(true);
    expect(canReviewNovel(author, { ownerId: "author-1" })).toBe(false); // own novel
    expect(canReviewNovel(author, { ownerId: "author-2" })).toBe(true);
    expect(canReviewNovel(otherAuthor, { ownerId: "author-1" })).toBe(true);
    expect(canReviewNovel(null, { ownerId: "author-1" })).toBe(false);
    expect(canReviewNovel(reader, { ownerId: null })).toBe(true);
  });

  it("limits editing to the comment author, never to removed rows", () => {
    expect(canEditContent(reader, { userId: "u-reader", status: "VISIBLE" })).toBe(true);
    expect(canEditContent(reader, { userId: "u-reader", status: "HIDDEN" })).toBe(true); // edit, not restore
    expect(canEditContent(reader, { userId: "u-reader", status: "REMOVED" })).toBe(false);
    expect(canEditContent(reader, { userId: "u-author", status: "VISIBLE" })).toBe(false);
    expect(canEditContent(moderator, { userId: "u-author", status: "VISIBLE" })).toBe(false);
    expect(canEditContent(null, { userId: "u-reader", status: "VISIBLE" })).toBe(false);
  });

  it("lets authors and novel owners delete, never strangers", () => {
    expect(canDeleteContent(reader, { userId: "u-reader", status: "VISIBLE" })).toBe(true);
    expect(canDeleteContent(author, { userId: "u-author-2", status: "VISIBLE" }, "author-1")).toBe(true); // owner
    expect(canDeleteContent(otherAuthor, { userId: "u-reader", status: "VISIBLE" }, "author-1")).toBe(false);
    expect(canDeleteContent(reader, { userId: "u-author", status: "VISIBLE" }, "author-1")).toBe(false);
    expect(canDeleteContent(reader, { userId: "u-reader", status: "REMOVED" })).toBe(false);
    expect(canDeleteContent(null, { userId: "u-reader", status: "VISIBLE" })).toBe(false);
    // Moderators act through the audited moderation API, not the delete route.
    expect(canDeleteContent(moderator, { userId: "u-author", status: "VISIBLE" }, "author-1")).toBe(false);
  });

  it("public queries only see visible, non-deleted rows", () => {
    expect(visibleContentWhere()).toEqual({ status: "VISIBLE", deletedAt: null });
  });
});
