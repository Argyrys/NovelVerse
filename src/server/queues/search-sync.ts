import { Queue } from "bullmq";
import { redisConnectionOptions } from "@/server/redis";
import { syncNovel } from "@/integrations/search/sync";
import { inc } from "@/server/observability/metrics";

/**
 * Search index sync queue (Phase 9).
 *
 * Novel writes (create / update / delete) enqueue a `sync-novel` job instead
 * of indexing inline; the `workers/` process consumes jobs and calls
 * `syncNovel`, which upserts or removes the document based on the novel's
 * current state (so soft-deletes and visibility changes drop stale docs).
 *
 * Honest degradation: when Redis is not configured, unreachable, or slow to
 * accept the job, the enqueue falls back to the Phase-8 in-process sync —
 * search stays fresh even with no worker running, at the cost of doing the
 * work on the request path.
 */

export const SEARCH_SYNC_QUEUE = "search-sync";
export const SYNC_NOVEL_JOB = "sync-novel";

export type SearchSyncJobData = { novelId: string };

/** How long a single `queue.add` may block before we degrade to a direct sync. */
const DEFAULT_ADD_TIMEOUT_MS = 2_500;

let queue: Queue<SearchSyncJobData> | null = null;

/** The shared BullMQ producer, or null when Redis is not configured. */
export function getSearchSyncQueue(): Queue<SearchSyncJobData> | null {
  const connection = redisConnectionOptions();
  if (!connection) return null;

  if (!queue) {
    queue = new Queue<SearchSyncJobData>(SEARCH_SYNC_QUEUE, {
      connection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 2_000 },
        // Keep recent history for observability without growing forever.
        removeOnComplete: { age: 3_600, count: 1_000 },
        removeOnFail: { age: 86_400, count: 5_000 },
      },
    });
    // Redis outages surface as connection errors on the queue; log them
    // instead of crashing the API process.
    queue.on("error", (err) => {
      console.warn(JSON.stringify({ level: "warn", msg: "search-sync queue error", error: err.message }));
    });
  }
  return queue;
}

/** Close and drop the producer singleton (graceful shutdown / tests). */
export async function closeSearchSyncQueue(): Promise<void> {
  const current = queue;
  queue = null;
  if (!current) return;
  try {
    await current.close();
  } catch {
    // A queue mid-reconnect may reject `close`; nothing left to release.
  }
}

/**
 * Enqueue a single-novel index sync.
 *
 * Never throws: if the job cannot be handed to Redis within the timeout the
 * sync runs in-process instead (fire-and-forget from the caller's view).
 */
export async function enqueueNovelSync(novelId: string, opts: { timeoutMs?: number } = {}): Promise<void> {
  const q = getSearchSyncQueue();
  if (!q) {
    // Redis not configured — same behaviour as Phases 1–8.
    await syncNovel(novelId);
    return;
  }

  const timeoutMs = opts.timeoutMs ?? DEFAULT_ADD_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;

  try {
    const add = q.add(SYNC_NOVEL_JOB, { novelId });
    // If the race loses, the add may still settle later (or never); make
    // sure a late rejection cannot surface as an unhandled rejection.
    add.catch(() => undefined);

    const timedOut = new Promise<"timeout">((resolve) => {
      timer = setTimeout(() => resolve("timeout"), timeoutMs);
    });

    const outcome = await Promise.race([add.then(() => "added" as const), timedOut]);
    if (outcome === "timeout") {
      throw new Error("Queue add timed out");
    }
    inc("searchSyncEnqueuedTotal");
  } catch {
    // Redis unreachable / queue unavailable — degrade to a direct sync.
    inc("searchSyncFallbackTotal");
    await syncNovel(novelId);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/** True when jobs will be routed through Redis (vs. the in-process fallback). */
export function isQueueConfigured(): boolean {
  return redisConnectionOptions() !== null;
}
