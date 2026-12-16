import { describe, expect, it } from "vitest";
import { ApiError } from "@/server/api/http";
import {
  chapterTranslationSaveSchema,
  glossaryUpsertSchema,
  languageCodeSchema,
  translationActionSchema,
  translationCreateSchema,
  translationListQuerySchema,
} from "@/modules/translations/schema";
import {
  canEditInStatus,
  deriveTranslationStatus,
  nextChapterTranslationStatus,
  translationProgress,
  translationStats,
} from "@/modules/translations/workflow";
import {
  canCreateTranslation,
  canViewTranslation,
  translationAccess,
} from "@/modules/translations/permissions";
import { languageLabel } from "@/modules/translations/languages";
import { isRichText, normalizeRichText, sanitizeRichText } from "@/modules/novels/content";
import type { CurrentUser } from "@/modules/auth/session";

const translator = { id: "u-translator", authorId: null, role: "TRANSLATOR" } as unknown as CurrentUser;
const otherTranslator = { id: "u-other", authorId: null, role: "TRANSLATOR" } as unknown as CurrentUser;
const admin = { id: "u-admin", authorId: null, role: "ADMIN" } as unknown as CurrentUser;
const author = { id: "u-author", authorId: "author-1", role: "AUTHOR" } as unknown as CurrentUser;
const reader = { id: "u-reader", authorId: null, role: "READER" } as unknown as CurrentUser;

const foreignNovel = { ownerId: "author-1" };
const ownNovel = { ownerId: "author-1" };

describe("translation schemas", () => {
  it("validates language codes", () => {
    expect(languageCodeSchema.safeParse("en").success).toBe(true);
    expect(languageCodeSchema.safeParse("zh-CN").success).toBe(true);
    expect(languageCodeSchema.safeParse("pt-BR").success).toBe(true);
    expect(languageCodeSchema.safeParse("english").success).toBe(false);
    expect(languageCodeSchema.safeParse("e").success).toBe(false);
    expect(languageCodeSchema.safeParse("en_US").success).toBe(false);
  });

  it("create requires distinct languages and defaults to HUMAN", () => {
    const parsed = translationCreateSchema.parse({
      novelId: "3f9c1c1e-0000-4000-8000-000000000001",
      sourceLanguage: "en",
      targetLanguage: "es",
    });
    expect(parsed.type).toBe("HUMAN");

    expect(
      translationCreateSchema.safeParse({
        novelId: "3f9c1c1e-0000-4000-8000-000000000001",
        sourceLanguage: "en",
        targetLanguage: "EN",
      }).success,
    ).toBe(false);
    expect(
      translationCreateSchema.safeParse({
        novelId: "not-a-uuid",
        sourceLanguage: "en",
        targetLanguage: "es",
      }).success,
    ).toBe(false);
  });

  it("list query applies defaults", () => {
    const parsed = translationListQuerySchema.parse({});
    expect(parsed.page).toBe(1);
    expect(parsed.scope).toBe("all");
    expect(translationListQuerySchema.safeParse({ status: "NOPE" }).success).toBe(false);
  });

  it("save schema rejects empty payloads", () => {
    expect(chapterTranslationSaveSchema.safeParse({}).success).toBe(false);
    expect(chapterTranslationSaveSchema.safeParse({ title: "Capítulo 1" }).success).toBe(true);
    expect(chapterTranslationSaveSchema.safeParse({ content: "<p>Hola</p>" }).success).toBe(true);
  });

  it("action schema requires a comment to reject and bounds the score", () => {
    expect(translationActionSchema.safeParse({ action: "approve" }).success).toBe(true);
    expect(translationActionSchema.safeParse({ action: "reject" }).success).toBe(false);
    expect(
      translationActionSchema.safeParse({ action: "reject", comment: "Needs work" }).success,
    ).toBe(true);
    expect(translationActionSchema.safeParse({ action: "publish" }).success).toBe(true);
    expect(translationActionSchema.safeParse({ action: "approve", score: 9 }).success).toBe(false);
    expect(translationActionSchema.safeParse({ action: "nope" }).success).toBe(false);
  });

  it("glossary validates entries", () => {
    expect(glossaryUpsertSchema.safeParse({ entries: [] }).success).toBe(true);
    expect(
      glossaryUpsertSchema.safeParse({
        entries: [{ source: "ember", target: "ascua", note: "keep lowercase" }],
      }).success,
    ).toBe(true);
    expect(glossaryUpsertSchema.safeParse({ entries: [{ source: "", target: "x" }] }).success).toBe(false);
    expect(glossaryUpsertSchema.safeParse({ entries: "nope" }).success).toBe(false);
  });
});

describe("translation workflow state machine", () => {
  it("walks the happy path save → submit → approve → publish", () => {
    expect(nextChapterTranslationStatus(null, "save")).toBe("DRAFT");
    expect(nextChapterTranslationStatus("DRAFT", "save")).toBe("DRAFT");
    expect(nextChapterTranslationStatus("REJECTED", "save")).toBe("DRAFT");
    expect(nextChapterTranslationStatus("DRAFT", "submit")).toBe("IN_REVIEW");
    expect(nextChapterTranslationStatus("IN_REVIEW", "approve")).toBe("APPROVED");
    expect(nextChapterTranslationStatus("APPROVED", "publish")).toBe("PUBLISHED");
    expect(nextChapterTranslationStatus("PUBLISHED", "unpublish")).toBe("APPROVED");
    expect(nextChapterTranslationStatus("PUBLISHED", "reopen")).toBe("DRAFT");
    expect(nextChapterTranslationStatus("IN_REVIEW", "withdraw")).toBe("DRAFT");
    expect(nextChapterTranslationStatus("IN_REVIEW", "reject")).toBe("REJECTED");
  });

  it("rejects invalid transitions with a 409 conflict", () => {
    const invalid: Array<[string | null, string]> = [
      ["DRAFT", "approve"],
      ["IN_REVIEW", "publish"],
      ["APPROVED", "save"],
      ["PUBLISHED", "submit"],
      ["REJECTED", "publish"],
      ["DRAFT", "withdraw"],
      [null, "approve"],
      [null, "publish"],
    ];

    for (const [status, action] of invalid) {
      let error: unknown = null;
      try {
        nextChapterTranslationStatus(status as never, action as never);
      } catch (err) {
        error = err;
      }
      expect(error, `${status} → ${action} should fail`).toBeInstanceOf(ApiError);
      expect((error as ApiError).status).toBe(409);
    }
  });

  it("knows which statuses allow editing", () => {
    expect(canEditInStatus(null)).toBe(true);
    expect(canEditInStatus("DRAFT")).toBe(true);
    expect(canEditInStatus("REJECTED")).toBe(true);
    expect(canEditInStatus("IN_REVIEW")).toBe(false);
    expect(canEditInStatus("APPROVED")).toBe(false);
    expect(canEditInStatus("PUBLISHED")).toBe(false);
  });

  it("derives the project status from chapter rows", () => {
    expect(deriveTranslationStatus([])).toBe("DRAFT");
    expect(deriveTranslationStatus(["REJECTED", "REJECTED"])).toBe("REJECTED");
    expect(deriveTranslationStatus(["DRAFT", "DRAFT"])).toBe("IN_PROGRESS");
    expect(deriveTranslationStatus(["DRAFT", "IN_REVIEW"])).toBe("IN_REVIEW");
    expect(deriveTranslationStatus(["IN_REVIEW", "APPROVED"])).toBe("APPROVED");
    expect(deriveTranslationStatus(["APPROVED", "PUBLISHED"])).toBe("PUBLISHED");
    expect(deriveTranslationStatus(["REJECTED", "PUBLISHED"])).toBe("PUBLISHED");
  });

  it("counts stats and progress", () => {
    const stats = translationStats(["DRAFT", "IN_REVIEW", "APPROVED", "PUBLISHED", "PUBLISHED"]);
    expect(stats).toEqual({
      total: 5,
      draft: 1,
      inReview: 1,
      approved: 1,
      published: 2,
      rejected: 0,
    });
    expect(translationProgress(stats)).toBe(40);
    expect(translationProgress(translationStats([]))).toBe(0);
  });
});

describe("translation access rules", () => {
  it("translators can create and edit but not review", () => {
    const access = translationAccess(translator, foreignNovel, null);
    expect(access.canCreate).toBe(true);
    expect(access.canEdit).toBe(true);
    expect(access.canReview).toBe(false);
    expect(access.canDelete).toBe(false);
  });

  it("the owning author manages translations of their own novel", () => {
    const access = translationAccess(author, ownNovel, "u-translator");
    expect(access.canCreate).toBe(true);
    expect(access.canEdit).toBe(true);
    expect(access.canReview).toBe(true);
    expect(access.canDelete).toBe(true);
  });

  it("admins can do everything", () => {
    expect(translationAccess(admin, foreignNovel, "u-translator")).toEqual({
      canCreate: true,
      canEdit: true,
      canReview: true,
      canDelete: true,
    });
  });

  it("readers have no access", () => {
    expect(translationAccess(reader, foreignNovel, "u-reader")).toEqual({
      canCreate: false,
      canEdit: false,
      canReview: false,
      canDelete: false,
    });
    expect(canCreateTranslation(reader)).toBe(false);
    expect(canViewTranslation(reader, foreignNovel, "u-reader")).toBe(false);
  });

  it("creators can delete their own project and strangers cannot view it", () => {
    const creator = translationAccess(translator, foreignNovel, "u-translator");
    expect(creator.canDelete).toBe(true);
    expect(canViewTranslation(translator, foreignNovel, "u-translator")).toBe(true);
    expect(canViewTranslation(otherTranslator, foreignNovel, "u-translator")).toBe(false);
    expect(canViewTranslation(null, foreignNovel, "u-translator")).toBe(false);
  });
});

describe("language helpers", () => {
  it("labels known codes and falls back to the code", () => {
    expect(languageLabel("es")).toBe("Spanish");
    expect(languageLabel("zh-cn")).toBe("Chinese (Simplified)");
    expect(languageLabel("xy")).toBe("XY");
  });
});

describe("rich-text normalization", () => {
  it("detects markup vs plain text", () => {
    expect(isRichText("<p>Hello</p>")).toBe(true);
    expect(isRichText("plain text")).toBe(false);
    expect(isRichText("5 > 3 and 2 < 4")).toBe(false);
  });

  it("wraps plain text into paragraphs and escapes HTML", () => {
    expect(normalizeRichText("")).toBe("");
    expect(normalizeRichText("  ")).toBe("");
    expect(normalizeRichText("One.\n\nTwo.")).toBe("<p>One.</p><p>Two.</p>");
    expect(normalizeRichText("5 > 3 & 2 < 4")).toBe("<p>5 &gt; 3 &amp; 2 &lt; 4</p>");
  });

  it("strips scripts and event handlers from rich text", () => {
    const dirty = '<p onclick="alert(1)">Hi<script>alert("xss")</script></p>';
    const clean = normalizeRichText(dirty);
    expect(clean).toBe("<p>Hi</p>");
    expect(sanitizeRichText('<a href="javascript:alert(1)">link</a>')).not.toContain("javascript:");
    expect(sanitizeRichText("<strong>ok</strong><img src=x onerror=alert(1)>")).toBe(
      "<strong>ok</strong>",
    );
  });
});
