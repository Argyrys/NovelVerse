import { describe, expect, it } from "vitest";
import {
  chapterListQuerySchema,
  novelListQuerySchema,
  searchQuerySchema,
} from "@/modules/novels/schema";

describe("novel list query schema", () => {
  it("applies safe defaults", () => {
    expect(novelListQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 24,
    });
  });

  it("coerces pagination values", () => {
    const parsed = novelListQuerySchema.parse({ page: "3", pageSize: "48" });
    expect(parsed.page).toBe(3);
    expect(parsed.pageSize).toBe(48);
  });

  it("rejects invalid enums", () => {
    expect(novelListQuerySchema.safeParse({ status: "NOT_A_STATUS" }).success).toBe(false);
    expect(novelListQuerySchema.safeParse({ origin: "PIRATED" }).success).toBe(false);
    expect(novelListQuerySchema.safeParse({ sort: "RANDOM" }).success).toBe(false);
  });

  it("rejects out-of-range pagination", () => {
    expect(novelListQuerySchema.safeParse({ page: 0 }).success).toBe(false);
    expect(novelListQuerySchema.safeParse({ pageSize: 500 }).success).toBe(false);
  });

  it("trims long queries instead of accepting arbitrary input", () => {
    expect(novelListQuerySchema.safeParse({ q: "x".repeat(500) }).success).toBe(false);
  });
});

describe("chapter list query schema", () => {
  it("caps page size", () => {
    expect(chapterListQuerySchema.parse({}).pageSize).toBe(50);
    expect(chapterListQuerySchema.safeParse({ pageSize: 5000 }).success).toBe(false);
  });
});

describe("search query schema", () => {
  it("requires a query", () => {
    expect(searchQuerySchema.safeParse({ q: "" }).success).toBe(false);
    expect(searchQuerySchema.safeParse({ q: "ashen" }).success).toBe(true);
    expect(searchQuerySchema.safeParse({ q: "ashen", limit: "10" }).data?.limit).toBe(10);
  });

  it("accepts optional catalog filters", () => {
    const parsed = searchQuerySchema.parse({ q: "ashen", genre: "fantasy", status: "ONGOING", sort: "POPULAR" });
    expect(parsed.genre).toBe("fantasy");
    expect(parsed.status).toBe("ONGOING");
    expect(parsed.sort).toBe("POPULAR");
  });

  it("rejects invalid filter values", () => {
    expect(searchQuerySchema.safeParse({ q: "x", status: "NOT_A_STATUS" }).success).toBe(false);
    expect(searchQuerySchema.safeParse({ q: "x", sort: "RANDOM" }).success).toBe(false);
  });
});
