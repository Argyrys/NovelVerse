import { ok } from "@/server/api/http";
import { prisma } from "@/server/db/prisma";
import { getRateLimitClient, isReady } from "@/server/redis";
import { getSearchClient } from "@/integrations/search/client";
import { probeStorage } from "@/integrations/storage/s3";

export const dynamic = "force-dynamic";

type CheckStatus = "up" | "down" | "degraded" | "not_configured";

/**
 * GET /api/health
 * Liveness/readiness probe. Reports per-dependency status honestly:
 * - database is required (503 when down)
 * - redis/search/storage are reported as degraded/not_configured when absent,
 *   but do not fail the probe (the app serves without them by design).
 */
export async function GET() {
  let database: "up" | "down" = "down";
  try {
    await prisma.$queryRaw`SELECT 1`;
    database = "up";
  } catch {
    database = "down";
  }

  // Redis: configured + ready?
  let redis: CheckStatus = "not_configured";
  try {
    const client = getRateLimitClient();
    if (client) {
      redis = isReady(client) ? "up" : "degraded";
      // If we are in a connecting state, give it a quick ping opportunity.
      if (redis === "degraded") {
        try {
          const pong = await Promise.race([
            client.ping(),
            new Promise<null>((resolve) => setTimeout(() => resolve(null), 500)),
          ]);
          if (pong === "PONG") redis = "up";
        } catch {
          /* still degraded */
        }
      }
    }
  } catch {
    redis = "degraded";
  }

  // Search (Meilisearch): configured?
  let search: CheckStatus = "not_configured";
  try {
    const meili = getSearchClient();
    if (meili) {
      const health = await Promise.race([
        meili.health(),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 800)),
      ]);
      search = health && (health as { status?: string }).status === "available" ? "up" : "degraded";
    }
  } catch {
    search = "degraded";
  }

  let storage: CheckStatus = "not_configured";
  try {
    const s = await probeStorage();
    storage = s === "ok" ? "up" : s;
  } catch {
    storage = "degraded";
  }

  const okStatus = database === "up";
  return ok(
    {
      status: okStatus ? "ok" : "degraded",
      checks: { database, redis, search, storage },
      version: process.env.npm_package_version ?? "0.1.0",
      timestamp: new Date().toISOString(),
    },
    { status: okStatus ? 200 : 503 },
  );
}
