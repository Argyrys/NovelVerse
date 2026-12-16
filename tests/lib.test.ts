import { describe, expect, it } from "vitest";
import { paginationMeta } from "@/server/api/http";
import { formatDate, formatRating, formatWordCount, readingTimeMinutes } from "@/lib/format";
import { parseSearchParams, firstParam, withParams } from "@/lib/search-params";
import { z } from "zod";

describe("pagination meta", () => {
  it("computes pages and navigation flags", () => {
    expect(paginationMeta(1, 24, 100)).toEqual({
      page: 1,
      pageSize: 24,
      total: 100,
      totalPages: 5,
      hasNext: true,
      hasPrev: false,
    });

    expect(paginationMeta(5, 24, 100).hasNext).toBe(false);
    expect(paginationMeta(3, 24, 100).hasPrev).toBe(true);
    expect(paginationMeta(1, 24, 0).totalPages).toBe(1);
  });
});

describe("formatting", () => {
  it("formats ratings to one decimal", () => {
    expect(formatRating(4.66)).toBe("4.7");
    expect(formatRating(0)).toBe("0.0");
  });

  it("formats word counts", () => {
    expect(formatWordCount(850)).toBe("850 words");
    expect(formatWordCount(12_400)).toBe("12.4k words");
  });

  it("estimates reading time", () => {
    expect(readingTimeMinutes(0)).toBe(1);
    expect(readingTimeMinutes(660)).toBe(3);
  });

  it("formats dates defensively", () => {
    expect(formatDate(null)).toBe("—");
    expect(formatDate("not-a-date")).toBe("—");
    expect(formatDate(new Date("2026-01-15"))).toContain("2026");
  });
});

describe("search params helpers", () => {
  const schema = z.object({
    q: z.string().optional(),
    page: z.coerce.number().int().min(1).default(1),
  });

  it("flattens array params and validates", () => {
    expect(firstParam(["a", "b"])).toBe("a");
    expect(firstParam(undefined)).toBeUndefined();
    expect(parseSearchParams(schema, { q: "dragons", page: "3" })).toEqual({ q: "dragons", page: 3 });
  });

  it("returns null on invalid input", () => {
    expect(parseSearchParams(schema, { page: "-4" })).toBeNull();
  });

  it("preserves existing params when overriding", () => {
    expect(withParams("/explore", { page: 2 }, { q: "x", page: "1" })).toBe("/explore?q=x&page=2");
    expect(withParams("/explore", { q: null }, { q: "x" })).toBe("/explore");
    expect(withParams("/explore", {}, {})).toBe("/explore");
  });
});
