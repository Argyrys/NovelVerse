import { afterAll, beforeEach, describe, expect, it, vi } from "vitest";
import { buildFilter, buildSearchRequest, buildSort } from "@/integrations/search/filters";
import {
  hitToNovelCard,
  novelIndexUid,
  toSearchDocument,
  type NovelSearchDocument,
} from "@/integrations/search/novel-index";
import { catalogQuery, searchNovels } from "@/integrations/search/search";
import { resetSearchClient } from "@/integrations/search/client";
import type { NovelCardDTO, NovelListResult } from "@/modules/novels/types";

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const card: NovelCardDTO = {
  id: "c1",
  slug: "the-ashen-crown",
  title: "The Ashen Crown",
  coverUrl: "https://example.com/cover.jpg",
  synopsis: "A crown of ash and old blood.",
  origin: "ORIGINAL",
  status: "ONGOING",
  language: "en",
  ratingAvg: 4.5,
  ratingCount: 120,
  chapterCount: 10,
  wordCount: 120_000,
  viewCount: 5_000,
  bookmarkCount: 300,
  isAdult: false,
  author: { id: "a1", penName: "Elara Voss", slug: "elara-voss", avatarUrl: null, verified: true },
  genres: [
    { name: "Fantasy", slug: "fantasy", color: "#9B7BFF" },
    { name: "Mystery", slug: "mystery", color: "#E5B86B" },
  ],
  lastChapterAt: new Date("2026-01-15T10:00:00.000Z"),
  publishedAt: new Date("2025-06-01T00:00:00.000Z"),
  createdAt: new Date("2025-05-01T00:00:00.000Z"),
};

const extras = {
  altTitle: "The Cinder Throne",
  tagNames: ["dragons", "magic"],
  tagSlugs: ["dragons", "magic"],
  ownerId: "owner-1",
  trendingScore: 88.5,
};

const document: NovelSearchDocument = toSearchDocument(card, extras);

const listResult: NovelListResult = {
  items: [card],
  meta: { page: 1, pageSize: 24, total: 1, totalPages: 1, hasNext: false, hasPrev: false },
};

// ---------------------------------------------------------------------------
// filters
// ---------------------------------------------------------------------------

describe("buildFilter", () => {
  it("returns undefined when no filters are set", () => {
    expect(buildFilter({})).toBeUndefined();
  });

  it("builds an AND expression from the provided filters", () => {
    const filter = buildFilter({
      genre: "fantasy",
      tag: "dragons",
      status: "ONGOING",
      origin: "ORIGINAL",
      language: "en",
    });
    expect(filter).toBe(
      'genreSlugs = "fantasy" AND tagSlugs = "dragons" AND status = "ONGOING" AND origin = "ORIGINAL" AND language = "en"',
    );
  });

  it("only includes set fields", () => {
    expect(buildFilter({ genre: "fantasy", status: "COMPLETED" })).toBe(
      'genreSlugs = "fantasy" AND status = "COMPLETED"',
    );
  });

  it("escapes quotes in values", () => {
    expect(buildFilter({ genre: 'we"ird' })).toBe('genreSlugs = "we\\"ird"');
  });
});

describe("buildSort", () => {
  it("maps every catalog sort onto index sort expressions", () => {
    expect(buildSort("TRENDING")).toEqual(["trendingScore:desc", "ratingAvg:desc"]);
    expect(buildSort("LATEST")).toEqual(["lastChapterAtEpoch:desc", "publishedAtEpoch:desc"]);
    expect(buildSort("POPULAR")).toEqual(["viewCount:desc"]);
    expect(buildSort("RATING")).toEqual(["ratingAvg:desc", "ratingCount:desc"]);
    expect(buildSort("NEWEST")).toEqual(["createdAtEpoch:desc"]);
    expect(buildSort("WORDS")).toEqual(["wordCount:desc"]);
  });

  it("returns undefined when no sort is requested (relevance ranking)", () => {
    expect(buildSort()).toBeUndefined();
  });
});

describe("buildSearchRequest", () => {
  it("applies defaults", () => {
    const request = buildSearchRequest({ q: "  ashen  " });
    expect(request).toEqual({
      q: "ashen",
      filter: undefined,
      sort: undefined,
      limit: 24,
      offset: 0,
      facets: ["genreSlugs"],
    });
  });

  it("computes the offset from pagination", () => {
    const request = buildSearchRequest({ q: "x", page: 3, pageSize: 10 });
    expect(request.limit).toBe(10);
    expect(request.offset).toBe(20);
  });

  it("clamps pageSize to the catalog maximum", () => {
    expect(buildSearchRequest({ q: "x", pageSize: 500 }).limit).toBe(60);
  });
});

// ---------------------------------------------------------------------------
// document mappers
// ---------------------------------------------------------------------------

describe("toSearchDocument / hitToNovelCard", () => {
  it("serializes dates and derives searchable/filterable fields", () => {
    expect(document.authorPenName).toBe("Elara Voss");
    expect(document.genreSlugs).toEqual(["fantasy", "mystery"]);
    expect(document.tagSlugs).toEqual(["dragons", "magic"]);
    expect(document.ownerId).toBe("owner-1");
    expect(document.trendingScore).toBe(88.5);
    expect(document.lastChapterAt).toBe("2026-01-15T10:00:00.000Z");
    expect(document.lastChapterAtEpoch).toBe(Date.parse("2026-01-15T10:00:00.000Z"));
    expect(document.createdAtEpoch).toBe(Date.parse("2025-05-01T00:00:00.000Z"));
  });

  it("uses epoch 0 for missing dates so nulls sort last", () => {
    const doc = toSearchDocument({ ...card, lastChapterAt: null, publishedAt: null }, extras);
    expect(doc.lastChapterAt).toBeNull();
    expect(doc.lastChapterAtEpoch).toBe(0);
    expect(doc.publishedAtEpoch).toBe(0);
  });

  it("round-trips a hit back into a public card DTO", () => {
    const revived = hitToNovelCard(document);
    expect(revived.id).toBe(card.id);
    expect(revived.title).toBe(card.title);
    expect(revived.lastChapterAt).toBeInstanceOf(Date);
    expect(revived.lastChapterAt?.toISOString()).toBe(card.lastChapterAt?.toISOString());
    expect(revived.createdAt).toBeInstanceOf(Date);
    // index internals must not leak into the API response
    expect(revived).not.toHaveProperty("genreSlugs");
    expect(revived).not.toHaveProperty("ownerId");
    expect(revived).not.toHaveProperty("trendingScore");
    expect(revived).not.toHaveProperty("lastChapterAtEpoch");
  });

  it("survives malformed dates from a corrupt index", () => {
    const revived = hitToNovelCard({ ...document, lastChapterAt: "not-a-date" });
    expect(revived.lastChapterAt).toBeNull();
  });
});

describe("novelIndexUid", () => {
  const original = process.env.MEILI_INDEX_PREFIX;

  beforeEach(() => {
    resetSearchClient();
  });

  it("applies the configured index prefix", () => {
    process.env.MEILI_INDEX_PREFIX = "staging_";
    expect(novelIndexUid()).toBe("staging_novels");
  });

  it("defaults to an unprefixed uid", () => {
    delete process.env.MEILI_INDEX_PREFIX;
    expect(novelIndexUid()).toBe("novels");
  });

  afterAll(() => {
    if (original === undefined) delete process.env.MEILI_INDEX_PREFIX;
    else process.env.MEILI_INDEX_PREFIX = original;
  });
});

// ---------------------------------------------------------------------------
// search orchestration
// ---------------------------------------------------------------------------

describe("searchNovels", () => {
  beforeEach(() => {
    resetSearchClient();
    vi.restoreAllMocks();
  });

  it("serves keyword queries from the index with facets and totals", async () => {
    const facets = { genreSlugs: { fantasy: 42 } };
    const result = await searchNovels(
      { q: "ashen", page: 2, pageSize: 10 },
      {},
      {
        queryIndex: vi.fn().mockResolvedValue({ hits: [document], total: 42, facets }),
        queryDatabase: vi.fn(),
      },
    );

    expect(result.engine).toBe("meilisearch");
    expect(result.items).toHaveLength(1);
    expect(result.items[0].id).toBe("c1");
    expect(result.items[0].lastChapterAt).toBeInstanceOf(Date);
    expect(result.meta).toMatchObject({ page: 2, pageSize: 10, total: 42, totalPages: 5, hasNext: true });
    expect(result.facets).toEqual(facets);
  });

  it("falls back to the database when the index query fails", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const queryDatabase = vi.fn().mockResolvedValue(listResult);

    const result = await searchNovels(
      { q: "ashen" },
      {},
      { queryIndex: vi.fn().mockRejectedValue(new Error("index down")), queryDatabase },
    );

    expect(result.engine).toBe("database");
    expect(result.items).toHaveLength(1);
    expect(queryDatabase).toHaveBeenCalledTimes(1);
    expect(queryDatabase).toHaveBeenCalledWith({ q: "ashen" }, {});
    expect(warn).toHaveBeenCalled();
  });

  it("stays silent when Meilisearch is simply not configured", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const previous = process.env.MEILI_HOST;
    delete process.env.MEILI_HOST;
    resetSearchClient();

    try {
      const result = await searchNovels(
        { q: "ashen" },
        {},
        { queryDatabase: vi.fn().mockResolvedValue(listResult) },
      );
      expect(result.engine).toBe("database");
      expect(warn).not.toHaveBeenCalled();
    } finally {
      if (previous !== undefined) process.env.MEILI_HOST = previous;
      resetSearchClient();
    }
  });

  it("bypasses the index for owner/staff queries (index only holds public novels)", async () => {
    const queryIndex = vi.fn();
    const queryDatabase = vi.fn().mockResolvedValue(listResult);

    const result = await searchNovels(
      { q: "secret", includeUnpublished: true },
      { viewerId: "u1", viewerRole: "AUTHOR" },
      { queryIndex, queryDatabase },
    );

    expect(queryIndex).not.toHaveBeenCalled();
    expect(result.engine).toBe("database");
  });

  it("bypasses the index when scoped to an owner", async () => {
    const queryIndex = vi.fn();

    await searchNovels({ q: "x", ownerId: "author-1" }, {}, { queryIndex, queryDatabase: vi.fn() });

    expect(queryIndex).not.toHaveBeenCalled();
  });
});

describe("catalogQuery", () => {
  it("routes keyword queries through search", async () => {
    const queryIndex = vi.fn().mockResolvedValue({ hits: [document], total: 1 });

    const result = await catalogQuery({ q: "ashen" }, {}, { queryIndex, queryDatabase: vi.fn() });

    expect(queryIndex).toHaveBeenCalledTimes(1);
    expect(result.engine).toBe("meilisearch");
  });

  it("routes plain listings to the database without touching the index", async () => {
    const queryIndex = vi.fn();

    const result = await catalogQuery({ sort: "POPULAR" }, {}, { queryIndex, queryDatabase: vi.fn().mockResolvedValue(listResult) });

    expect(queryIndex).not.toHaveBeenCalled();
    expect(result.engine).toBe("database");
    expect(result.items).toHaveLength(1);
  });
});
