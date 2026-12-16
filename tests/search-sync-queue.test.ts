import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

// Mock the real sync so tests never touch Meilisearch or the database.
vi.mock("@/integrations/search/sync", () => ({
  syncNovel: vi.fn(async () => undefined),
  removeNovelFromIndex: vi.fn(async () => undefined),
  reindexAll: vi.fn(async () => ({ status: "skipped" as const, reason: "mocked" })),
}));

import { syncNovel } from "@/integrations/search/sync";
import { enqueueNovelSync, getSearchSyncQueue, closeSearchSyncQueue, isQueueConfigured, SEARCH_SYNC_QUEUE } from "@/server/queues/search-sync";
import { closeRedis } from "@/server/redis";

const NOVEL_ID = "11111111-2222-3333-4444-555555555555";
const originalRedisUrl = process.env.REDIS_URL;

const mockedSync = vi.mocked(syncNovel);

beforeEach(() => {
  mockedSync.mockClear();
});

afterEach(async () => {
  // Close any queue a test opened so retry timers do not leak between tests.
  await closeSearchSyncQueue();
  await closeRedis();
  if (originalRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = originalRedisUrl;
});

describe("search-sync queue", () => {
  it("declares stable queue and job names", () => {
    expect(SEARCH_SYNC_QUEUE).toBe("search-sync");
  });

  it("degrades to a direct sync when Redis is unreachable", async () => {
    // A port nothing listens on: `queue.add` cannot succeed.
    process.env.REDIS_URL = "redis://127.0.0.1:63990";

    await enqueueNovelSync(NOVEL_ID, { timeoutMs: 300 });

    expect(mockedSync).toHaveBeenCalledTimes(1);
    expect(mockedSync).toHaveBeenCalledWith(NOVEL_ID);
    expect(isQueueConfigured()).toBe(true); // configured, just unreachable
  });

  it("degrades to a direct sync when Redis is not configured", async () => {
    process.env.REDIS_URL = "";

    await enqueueNovelSync(NOVEL_ID);

    expect(mockedSync).toHaveBeenCalledTimes(1);
    expect(isQueueConfigured()).toBe(false);
    expect(getSearchSyncQueue()).toBeNull();
  });

  it("never throws when the queue add fails", async () => {
    process.env.REDIS_URL = "redis://127.0.0.1:63990";

    await expect(enqueueNovelSync(NOVEL_ID, { timeoutMs: 200 })).resolves.toBeUndefined();
  });
});
