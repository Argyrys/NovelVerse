import { ApiError } from "./http";
import { getRateLimitClient, isReady } from "../redis";

/**
 * Rate limiting (Phase 9).
 *
 * Two tiers, one interface:
 *  - `rateLimit` is the original synchronous, in-process sliding window.
 *    It is the fallback whenever Redis is not configured or unreachable, and
 *    it remains the behaviour single-instance deployments see when Redis is
 *    down — never fail-open to unlimited.
 *  - `rateLimitShared` records hits in Redis through an atomic Lua script,
 *    so limits hold across processes (API instances, workers).
 *
 * `enforceRateLimit` is async since Phase 9 and must be awaited at every
 * call site; `tests/rate-limit-coverage.test.ts` fails the suite if a route
 * forgets the `await` (a missing await would otherwise silently skip the
 * limit, because `Promise<void>` is assignable to `void`).
 */

type Bucket = { hits: number[]; };

const store = new Map<string, Bucket>();
const MAX_BUCKETS = 50_000;

export type RateLimitResult = {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
};

/** In-process sliding window (Phase 1 behaviour; also the Redis fallback). */
export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()): RateLimitResult {
  if (store.size > MAX_BUCKETS) {
    // Opportunistic cleanup of expired buckets to bound memory.
    for (const [k, bucket] of store) {
      if (bucket.hits.every((t) => t + windowMs <= now)) store.delete(k);
    }
  }

  let bucket = store.get(key);
  if (!bucket) {
    bucket = { hits: [] };
    store.set(key, bucket);
  }

  bucket.hits = bucket.hits.filter((t) => t + windowMs > now);

  if (bucket.hits.length >= limit) {
    const oldest = bucket.hits[0];
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.max(1, Math.ceil((oldest + windowMs - now) / 1000)),
    };
  }

  bucket.hits.push(now);
  return { allowed: true, remaining: limit - bucket.hits.length, retryAfterSeconds: 0 };
}

/**
 * Atomic sliding window over a Redis ZSET.
 *
 * Returns a 3-element array: [overLimit(0|1), remaining, retryAfterSeconds].
 * The member embeds a random suffix so two hits in the same millisecond are
 * distinct entries.
 */
const REDIS_RATE_LIMIT_LUA = `
local key = KEYS[1]
local now = tonumber(ARGV[1])
local window = tonumber(ARGV[2])
local limit = tonumber(ARGV[3])
local member = ARGV[4]

redis.call('ZREMRANGEBYSCORE', key, '-inf', now - window)
local count = redis.call('ZCARD', key)

if count < limit then
  redis.call('ZADD', key, now, member)
  redis.call('PEXPIRE', key, window)
  return {0, limit - count - 1, 0}
end

local oldest = redis.call('ZRANGE', key, 0, 0, 'WITHSCORES')
local retry = 1
if oldest[2] then
  retry = math.ceil((tonumber(oldest[2]) + window - now) / 1000)
end
if retry < 1 then
  retry = 1
end
return {1, 0, retry}
`;

const KEY_PREFIX = "novelverse:rl:";

function randomMember(now: number): string {
  return `${now}:${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * Shared (cross-process) rate limiter. Falls back to the in-process window
 * whenever Redis is not configured, not yet connected, or errors mid-flight —
 * the request is throttled either way, never unthrottled.
 */
export async function rateLimitShared(key: string, limit: number, windowMs: number, now = Date.now()): Promise<RateLimitResult> {
  const client = getRateLimitClient();
  if (!client || !isReady(client)) {
    return rateLimit(key, limit, windowMs, now);
  }

  try {
    const reply = (await client.eval(
      REDIS_RATE_LIMIT_LUA,
      1,
      KEY_PREFIX + key,
      String(now),
      String(windowMs),
      String(limit),
      randomMember(now),
    )) as [number, number, number];

    const [overLimit, remaining, retryAfterSeconds] = reply;
    if (overLimit === 1) {
      return { allowed: false, remaining: 0, retryAfterSeconds: Math.max(1, retryAfterSeconds) };
    }
    return { allowed: true, remaining, retryAfterSeconds: 0 };
  } catch {
    // Redis dropped between the readiness check and the call.
    return rateLimit(key, limit, windowMs, now);
  }
}

/** Extract a stable client identifier from an incoming request. */
export function clientIp(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  if (forwarded) return forwarded.split(",")[0].trim();
  return request.headers.get("x-real-ip") ?? "unknown";
}

/**
 * Enforce a rate limit for a request; throws `ApiError.tooMany` when exceeded.
 * @param name logical bucket, e.g. "auth:login" or "api:novels"
 */
export async function enforceRateLimit(
  request: Request,
  name: string,
  { limit = 60, windowMs = 60_000 }: { limit?: number; windowMs?: number } = {},
): Promise<void> {
  const result = await rateLimitShared(`${name}:${clientIp(request)}`, limit, windowMs);
  if (!result.allowed) {
    throw ApiError.tooMany("Too many requests. Please try again shortly.", result.retryAfterSeconds);
  }
}
