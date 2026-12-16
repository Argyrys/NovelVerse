import { describe, expect, it } from "vitest";
import {
  novelCreateSchema,
  novelUpdateSchema,
  chapterCreateSchema,
  chapterUpdateSchema,
} from "@/modules/novels/schema";
import { countWordsFromHtml } from "@/modules/novels/content";
import { applyChapterStatus, applyNovelStatus, isNovelOwner } from "@/modules/novels/authoring";
import type { CurrentUser } from "@/modules/auth/session";

const user = {
  id: "user-1",
  authorId: "author-1",
  role: "AUTHOR",
} as unknown as CurrentUser;

describe("novel schemas", () => {
  it("accepts a valid create payload", () => {
    const parsed = novelCreateSchema.parse({
      title: "The Long Way Home",
      synopsis: "A journey.",
    });
    expect(parsed.status).toBeUndefined();
  });

  it("rejects a missing title or synopsis", () => {
    expect(novelCreateSchema.safeParse({ synopsis: "no title" }).success).toBe(false);
    expect(novelCreateSchema.safeParse({ title: "x" }).success).toBe(false);
  });

  it("update schema allows partial updates and status", () => {
    expect(novelUpdateSchema.safeParse({ status: "ONGOING" }).success).toBe(true);
    expect(novelUpdateSchema.safeParse({ status: "NOPE" }).success).toBe(false);
  });
});

describe("chapter schemas", () => {
  it("create requires a title", () => {
    expect(chapterCreateSchema.safeParse({}).success).toBe(false);
    expect(chapterCreateSchema.safeParse({ title: "Chapter 1" }).success).toBe(true);
  });

  it("update rejects an empty payload", () => {
    expect(chapterUpdateSchema.safeParse({}).success).toBe(false);
    expect(chapterUpdateSchema.safeParse({ title: "New title" }).success).toBe(true);
  });
});

describe("countWordsFromHtml", () => {
  it("counts words after stripping tags and decoding entities", () => {
    expect(countWordsFromHtml("<p>Hello world</p><p>Second</p>")).toBe(3);
    expect(countWordsFromHtml("<h1>Title</h1><ul><li>a</li><li>b</li></ul>")).toBe(3);
    expect(countWordsFromHtml("")).toBe(0);
  });
});

describe("status transition helpers", () => {
  it("applyNovelStatus clears timestamps for DRAFT and stamps publishedAt otherwise", () => {
    const record = { status: "ONGOING" as const, publishedAt: null, completedAt: null };
    applyNovelStatus(record, "DRAFT");
    expect(record.publishedAt).toBeNull();
    applyNovelStatus(record, "ONGOING");
    expect(record.publishedAt).not.toBeNull();
    applyNovelStatus(record, "COMPLETED");
    expect(record.completedAt).not.toBeNull();
    applyNovelStatus(record, "HIATUS");
    expect(record.completedAt).toBeNull();
  });

  it("applyChapterStatus stamps publishedAt only for PUBLISHED", () => {
    const record = { status: "DRAFT" as const, publishedAt: null };
    applyChapterStatus(record, "DRAFT");
    expect(record.publishedAt).toBeNull();
    applyChapterStatus(record, "PUBLISHED");
    expect(record.publishedAt).not.toBeNull();
    applyChapterStatus(record, "DRAFT");
    expect(record.publishedAt).toBeNull();
  });

  it("isNovelOwner matches the owning author", () => {
    const novel = { ownerId: "author-1" };
    expect(isNovelOwner(user, novel)).toBe(true);
    expect(isNovelOwner(null, novel)).toBe(false);
    expect(isNovelOwner(user, { ownerId: null })).toBe(false);
  });
});
