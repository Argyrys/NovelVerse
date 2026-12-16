import Redis from "ioredis";

/**
 * Shared Redis connections (Phase 9).
 *
 * Two consumers need Redis:
 *  - the API process, for the shared (cross-instance) rate limiter, and
 *  - BullMQ producers/consumers, for background jobs (search sync).
 *
 * Everything here degrades honestly: when `REDIS_URL` is unset or Redis is
 * unreachable, callers fall back to their in-process behaviour instead of
 * failing the request. Connections are lazy — importing this module never
 * opens a socket.
 *
 * The singleton is stored on `globalThis` so Next.js dev-mode module
 * re-evaluation does not leak connections.
 */

type RedisCli = Redis;

type GlobalWithRedis = typeof globalThis & {
  __novelverseRateLimitRedis?: RedisCli | null;
};

/** Raw Redis connection URL, or null when Redis is not configured. */
export function redisUrl(): string | null {
  const url = process.env.REDIS_URL?.trim();
  return url ? url : null;
}

export type ParsedRedisUrl = {
  host: string;
  port: number;
  username?: string;
  password?: string;
  db?: number;
  tls?: boolean;
};

/**
 * Parse `redis://` / `rediss://` URLs into the option shape BullMQ and
 * ioredis both understand. Throws on a malformed URL so misconfiguration
 * is loud at startup rather than silent at request time.
 */
export function parseRedisUrl(raw: string): ParsedRedisUrl {
  const url = new URL(raw);
  const protocol = url.protocol.replace(/:$/, "");
  if (protocol !== "redis" && protocol !== "rediss") {
    throw new Error(`Unsupported REDIS_URL protocol "${protocol}" (expected redis:// or rediss://).`);
  }

  const parsed: ParsedRedisUrl = {
    host: url.hostname || "127.0.0.1",
    port: url.port ? Number(url.port) : 6379,
    tls: protocol === "rediss",
  };
  if (url.username) parsed.username = decodeURIComponent(url.username);
  if (url.password) parsed.password = decodeURIComponent(url.password);

  const db = url.pathname.replace(/^\//, "");
  if (db) {
    const index = Number(db);
    if (!Number.isInteger(index)) throw new Error(`Invalid Redis database in REDIS_URL: "${db}".`);
    parsed.db = index;
  }
  return parsed;
}

/** ioredis options for the given URL, or null when Redis is not configured. */
export function redisConnectionOptions(
  rawUrl = redisUrl(),
): (Omit<ParsedRedisUrl, "tls"> & { tls?: Record<string, never>; maxRetriesPerRequest: null; enableOfflineQueue: boolean }) | null {
  if (!rawUrl) return null;
  const { tls, ...parsed } = parseRedisUrl(rawUrl);
  return { ...parsed, ...(tls ? { tls: {} as Record<string, never> } : {}), maxRetriesPerRequest: null, enableOfflineQueue: false };
}

/**
 * Shared connection used by the rate limiter. Fail-fast: commands issued
 * while disconnected reject immediately (no offline queue) so callers can
 * fall back to the in-process limiter instead of hanging a request.
 */
export function getRateLimitClient(): RedisCli | null {
  const rawUrl = redisUrl();
  if (!rawUrl) return null;

  const store = globalThis as GlobalWithRedis;
  if (store.__novelverseRateLimitRedis) return store.__novelverseRateLimitRedis;

  const client = new Redis(rawUrl, {
    lazyConnect: true,
    enableOfflineQueue: false,
    connectTimeout: 2_000,
    maxRetriesPerRequest: 1,
    retryStrategy: (times) => Math.min(times * 500, 5_000),
  });
  // The limiter checks `status === "ready"` before every command; surface
  // connection errors on the object instead of crashing the process.
  client.on("error", () => undefined);

  store.__novelverseRateLimitRedis = client;
  // Kick off the connection; `status` transitions to "ready" when live.
  void client.connect().catch(() => undefined);
  return client;
}

/** True when the given client has a live connection. */
export function isReady(client: RedisCli): boolean {
  return client.status === "ready";
}

/** Close any lazily-created connections (graceful shutdown / tests). */
export async function closeRedis(): Promise<void> {
  const store = globalThis as GlobalWithRedis;
  const client = store.__novelverseRateLimitRedis;
  store.__novelverseRateLimitRedis = null;
  if (!client) return;
  try {
    await client.quit();
  } catch {
    client.disconnect();
  }
}
