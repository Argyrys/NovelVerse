/**
 * NovelVerse background workers (Phase 9).
 *
 * Run with:  pnpm workers   (requires REDIS_URL; exits with an error otherwise)
 *
 * Consumes the `search-sync` queue: novel create/update/delete requests
 * enqueue a job, and this process applies it to the Meilisearch index via
 * `syncNovel` (which upserts public novels and removes the rest). Jobs are
 * retried 3x with exponential backoff by the queue's default job options.
 */
import "../scripts/load-env"; // must run before any module reads process.env
import { Worker, UnrecoverableError, type Job } from "bullmq";
import { SEARCH_SYNC_QUEUE, SYNC_NOVEL_JOB, type SearchSyncJobData } from "../src/server/queues/search-sync";
import { redisConnectionOptions, closeRedis } from "../src/server/redis";
import { syncNovel } from "../src/integrations/search/sync";
import { disconnectPrisma } from "../src/server/db/prisma";

const CONCURRENCY = 5;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function log(level: "info" | "warn" | "error", msg: string, fields: Record<string, unknown> = {}): void {
  const line = JSON.stringify({ ts: new Date().toISOString(), level, msg, ...fields });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

async function processJob(job: Job<SearchSyncJobData>): Promise<{ novelId: string }> {
  const novelId = job.data?.novelId;
  if (typeof novelId !== "string" || !UUID_RE.test(novelId)) {
    // Poison message: fail without burning the retry budget.
    throw new UnrecoverableError(`Invalid novelId in ${SYNC_NOVEL_JOB} job: ${String(novelId)}`);
  }

  await syncNovel(novelId);
  return { novelId };
}

async function main(): Promise<void> {
  const connection = redisConnectionOptions();
  if (!connection) {
    log("error", "REDIS_URL is not configured — the worker has nothing to consume.", {
      hint: "Set REDIS_URL in .env (see .env.example) and restart.",
    });
    process.exitCode = 1;
    return;
  }

  const worker = new Worker<SearchSyncJobData>(SEARCH_SYNC_QUEUE, processJob, {
    connection,
    concurrency: CONCURRENCY,
  });

  worker.on("completed", (job) => {
    log("info", "search-sync completed", { jobId: job.id, novelId: job.data.novelId });
  });
  worker.on("failed", (job, err) => {
    log("warn", "search-sync failed", {
      jobId: job?.id,
      novelId: job?.data?.novelId,
      attempt: job?.attemptsMade,
      error: err.message,
    });
  });
  worker.on("error", (err) => {
    log("error", "worker error", { error: err.message });
  });

  log("info", "worker started", { queue: SEARCH_SYNC_QUEUE, concurrency: CONCURRENCY });

  let shuttingDown = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    log("info", "shutting down", { signal });
    try {
      // Waits for in-flight jobs to finish (or time out) before closing.
      await worker.close();
      await closeRedis();
      await disconnectPrisma();
      log("info", "shutdown complete");
      process.exit(0);
    } catch (err) {
      log("error", "shutdown failed", { error: err instanceof Error ? err.message : String(err) });
      process.exit(1);
    }
  };

  process.on("SIGINT", () => void shutdown("SIGINT"));
  process.on("SIGTERM", () => void shutdown("SIGTERM"));
}

main().catch((err) => {
  log("error", "worker crashed", { error: err instanceof Error ? err.message : String(err) });
  process.exit(1);
});
