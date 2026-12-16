import { afterEach, describe, expect, it, vi } from "vitest";
import {
  clampPercentage,
  loadLocalResume,
  readingTimeLeftMinutes,
  restoreScrollTarget,
  saveLocalResume,
  scrollPercentage,
  shouldRestorePosition,
  upsertLocalResume,
  type ResumeMap,
  type ResumeState,
} from "@/modules/progress/helpers";
import { progressInputSchema, progressQuerySchema } from "@/modules/progress/schema";

const resume: ResumeState = { position: 1200, percentage: 42.5, completed: false };

describe("clampPercentage", () => {
  it("clamps into 0–100 and rounds to one decimal", () => {
    expect(clampPercentage(-5)).toBe(0);
    expect(clampPercentage(101)).toBe(100);
    expect(clampPercentage(42.555)).toBe(42.6);
  });

  it("treats non-finite input as zero", () => {
    expect(clampPercentage(Number.NaN)).toBe(0);
    expect(clampPercentage(Number.POSITIVE_INFINITY)).toBe(0);
  });
});

describe("shouldRestorePosition", () => {
  it("accepts a normal in-progress resume", () => {
    expect(shouldRestorePosition(resume)).toBe(true);
  });

  it("rejects missing, completed and near-empty resumes", () => {
    expect(shouldRestorePosition(null)).toBe(false);
    expect(shouldRestorePosition(undefined)).toBe(false);
    expect(shouldRestorePosition({ ...resume, completed: true })).toBe(false);
    expect(shouldRestorePosition({ ...resume, percentage: 0.5, position: 0 })).toBe(false);
    expect(shouldRestorePosition({ ...resume, position: 0 })).toBe(false);
  });
});

describe("restoreScrollTarget", () => {
  it("prefers the device-independent percentage", () => {
    expect(restoreScrollTarget(resume, 10_000)).toBe(4250);
  });

  it("falls back to pixels when under 1%", () => {
    expect(restoreScrollTarget({ ...resume, percentage: 0, position: 800 }, 10_000)).toBe(800);
  });

  it("clamps to the scrollable range", () => {
    expect(restoreScrollTarget({ ...resume, percentage: 99 }, 500)).toBe(495);
    expect(restoreScrollTarget({ ...resume, percentage: 150 }, 500)).toBe(500);
    expect(restoreScrollTarget({ ...resume, percentage: 0, position: 9999 }, 500)).toBe(500);
    expect(restoreScrollTarget(resume, 0)).toBe(0);
  });
});

describe("scrollPercentage", () => {
  it("returns a clamped percentage of the range", () => {
    expect(scrollPercentage(500, 1000)).toBe(50);
    expect(scrollPercentage(-10, 1000)).toBe(0);
    expect(scrollPercentage(5000, 1000)).toBe(100);
    expect(scrollPercentage(100, 0)).toBe(0);
    expect(scrollPercentage(Number.NaN, 1000)).toBe(0);
  });
});

describe("readingTimeLeftMinutes", () => {
  it("scales remaining words at 220 wpm", () => {
    expect(readingTimeLeftMinutes(2200, 0)).toBe(10);
    expect(readingTimeLeftMinutes(2200, 50)).toBe(5);
    expect(readingTimeLeftMinutes(2200, 100)).toBe(0);
  });

  it("never returns negative or non-finite times", () => {
    expect(readingTimeLeftMinutes(0, 50)).toBe(0);
    expect(readingTimeLeftMinutes(-100, 50)).toBe(0);
    expect(readingTimeLeftMinutes(Number.NaN, 50)).toBe(0);
  });
});

describe("upsertLocalResume", () => {
  it("inserts and replaces entries", () => {
    const map = upsertLocalResume({}, "ch1", resume);
    expect(map.ch1).toEqual(resume);

    const updated = upsertLocalResume(map, "ch1", { ...resume, percentage: 90 });
    expect(updated.ch1.percentage).toBe(90);
    expect(Object.keys(updated)).toHaveLength(1);
  });

  it("caps the map at the most recently written chapters", () => {
    let map: ResumeMap = {};
    for (let i = 0; i < 60; i++) map = upsertLocalResume(map, `ch${i}`, resume, 50);
    expect(Object.keys(map)).toHaveLength(50);
    expect(map.ch0).toBeUndefined(); // oldest evicted
    expect(map.ch59).toBeDefined(); // newest kept
  });
});

describe("localStorage resume round-trip (stubbed browser storage)", () => {
  afterEach(() => vi.unstubAllGlobals());

  function stubStorage() {
    const store = new Map<string, string>();
    const localStorage = {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => void store.set(key, value),
      removeItem: (key: string) => void store.delete(key),
      clear: () => store.clear(),
    };
    vi.stubGlobal("window", { localStorage });
    return store;
  }

  it("saves and loads a chapter resume", () => {
    stubStorage();
    saveLocalResume("chapter-abc", resume);
    expect(loadLocalResume("chapter-abc")).toEqual(resume);
    expect(loadLocalResume("chapter-xyz")).toBeNull();
  });

  it("returns null for corrupt payloads", () => {
    const store = stubStorage();
    store.set("novelverse:reader-resume:v1", "{not json");
    expect(loadLocalResume("chapter-abc")).toBeNull();
  });

  it("is a no-op without a window (SSR)", () => {
    vi.unstubAllGlobals();
    expect(loadLocalResume("chapter-abc")).toBeNull();
    expect(() => saveLocalResume("chapter-abc", resume)).not.toThrow();
  });
});

describe("progress schemas", () => {
  it("accepts a valid progress payload", () => {
    const parsed = progressInputSchema.parse({
      novelId: "3f1a5b7c-1111-4222-8333-444455556666",
      chapterId: "9f8e7d6c-7777-4888-9999-000011112222",
      percentage: 42.5,
    });
    expect(parsed.position).toBe(0);
    expect(parsed.completed).toBe(false);
  });

  it("rejects out-of-range percentages and bad uuids", () => {
    const base = {
      novelId: "3f1a5b7c-1111-4222-8333-444455556666",
      chapterId: "9f8e7d6c-7777-4888-9999-000011112222",
    };
    expect(progressInputSchema.safeParse({ ...base, percentage: 101 }).success).toBe(false);
    expect(progressInputSchema.safeParse({ ...base, percentage: -1 }).success).toBe(false);
    expect(progressInputSchema.safeParse({ ...base, position: -5, percentage: 10 }).success).toBe(false);
    expect(progressInputSchema.safeParse({ ...base, novelId: "nope", percentage: 10 }).success).toBe(false);
  });

  it("makes novelId optional on the query schema", () => {
    expect(progressQuerySchema.parse({}).novelId).toBeUndefined();
    expect(progressQuerySchema.parse({ novelId: "3f1a5b7c-1111-4222-8333-444455556666" }).novelId).toBe(
      "3f1a5b7c-1111-4222-8333-444455556666",
    );
    expect(progressQuerySchema.safeParse({ novelId: "bad" }).success).toBe(false);
  });
});
