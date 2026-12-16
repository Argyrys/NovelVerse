/**
 * Rebuild the Meilisearch novel index from the database.
 *
 * Run with:  pnpm search:reindex
 * Skips cleanly when MEILI_HOST is not configured.
 */
import "./load-env"; // must run before any module reads process.env
import { reindexAll } from "../src/integrations/search/sync";
import { disconnectPrisma } from "../src/server/db/prisma";

async function main() {
  const summary = await reindexAll();

  if (summary.status === "skipped") {
    console.log(`Search reindex skipped: ${summary.reason}`);
    return;
  }

  console.log(`Search index rebuilt: ${summary.indexed} novels in ${summary.durationMs}ms`);
}

main()
  .catch((err) => {
    console.error("Search reindex failed:", err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(() => disconnectPrisma());
