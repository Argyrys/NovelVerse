import { describe, expect, it, afterEach } from "vitest";
import { rateLimit, rateLimitShared, enforceRateLimit, clientIp } from "@/server/api/rate-limit";
import { closeRedis } from "@/server/redis";

const originalRedisUrl = process.env.REDIS_URL;

/** Point the limiter at no Redis (in-process fallback) for a single test. */
function withoutRedis(): void {
  process.env.REDIS_URL = "";
}

afterEach(async () => {
  if (originalRedisUrl === undefined) delete process.env.REDIS_URL;
  else process.env.REDIS_URL = originalRedisUrl;
  await closeRedis();
});

describe("rate limiter", () => {
  it("allows requests below the limit", () => {
    const now = 1_000_000;
    for (let i = 0; i < 5; i++) {
      expect(rateLimit("test:allow", 5, 60_000, now).allowed).toBe(true);
    }
  });

  it("blocks requests over the limit and reports retry-after", () => {
    const now = 2_000_000;
    for (let i = 0; i < 3; i++) rateLimit("test:block", 3, 60_000, now);

    const blocked = rateLimit("test:block", 3, 60_000, now);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    expect(blocked.remaining).toBe(0);
  });

  it("resets after the window expires", () => {
    const start = 3_000_000;
    rateLimit("test:window", 1, 1_000, start);
    expect(rateLimit("test:window", 1, 1_000, start).allowed).toBe(false);
    expect(rateLimit("test:window", 1, 1_000, start + 1_001).allowed).toBe(true);
  });

  it("keeps buckets independent", () => {
    const now = 4_000_000;
    rateLimit("bucket-a", 1, 60_000, now);
    expect(rateLimit("bucket-a", 1, 60_000, now).allowed).toBe(false);
    expect(rateLimit("bucket-b", 1, 60_000, now).allowed).toBe(true);
  });
});

describe("rateLimitShared (no Redis configured)", () => {
  it("falls back to the in-process window", async () => {
    withoutRedis();
    const key = "shared:fallback";
    const now = 5_000_000;

    expect(await rateLimitShared(key, 2, 60_000, now)).toEqual({ allowed: true, remaining: 1, retryAfterSeconds: 0 });
    expect(await rateLimitShared(key, 2, 60_000, now)).toEqual({ allowed: true, remaining: 0, retryAfterSeconds: 0 });

    const denied = await rateLimitShared(key, 2, 60_000, now);
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterSeconds).toBeGreaterThan(0);
  });
});

describe("enforceRateLimit", () => {
  it("throws ApiError.tooMany when the shared limiter denies", async () => {
    withoutRedis();
    const request = new Request("http://localhost/api/test", { headers: { "x-forwarded-for": "203.0.113.7" } });

    await enforceRateLimit(request, "test:enforce", { limit: 1, windowMs: 60_000 });
    await expect(enforceRateLimit(request, "test:enforce", { limit: 1, windowMs: 60_000 })).rejects.toMatchObject({
      status: 429,
      code: "RATE_LIMITED",
    });

    // A different client stays within its own bucket.
    const other = new Request("http://localhost/api/test", { headers: { "x-forwarded-for": "203.0.113.8" } });
    await enforceRateLimit(other, "test:enforce", { limit: 1, windowMs: 60_000 });
  });

  it("extracts the client id from forwarded headers", () => {
    expect(clientIp(new Request("http://x", { headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8" } }))).toBe("1.2.3.4");
    expect(clientIp(new Request("http://x"))).toBe("unknown");
  });
});

// Integration coverage for the Lua sliding window; skipped when no local
// Redis is reachable so `pnpm test` stays green on machines without it.
const redisProbeUrl = process.env.REDIS_URL?.trim() || "redis://127.0.0.1:6379";
const redisAvailable = await (async () => {
  const { default: Redis } = await import("ioredis");
  const client = new Redis(redisProbeUrl, {
    lazyConnect: true,
    connectTimeout: 1_000,
    maxRetriesPerRequest: 1,
    retryStrategy: () => null,
  });
  client.on("error", () => undefined);
  try {
    await client.connect();
    await client.ping();
    return true;
  } catch {
    return false;
  } finally {
    client.disconnect();
  }
})();

describe.skipIf(!redisAvailable)("rateLimitShared (live Redis)", () => {
  it("enforces the limit atomically across calls", async () => {
    process.env.REDIS_URL = redisProbeUrl;
    const key = `test:shared:${Date.now()}`;

    for (let i = 0; i < 3; i++) {
      const res = await rateLimitShared(key, 3, 60_000);
      expect(res.allowed).toBe(true);
      expect(res.remaining).toBe(2 - i);
    }

    const denied = await rateLimitShared(key, 3, 60_000);
    expect(denied.allowed).toBe(false);
    expect(denied.remaining).toBe(0);
    expect(denied.retryAfterSeconds).toBeGreaterThanOrEqual(1);
  });

  it("keeps keys independent and expires with the window", async () => {
    process.env.REDIS_URL = redisProbeUrl;
    const stamp = Date.now();

    expect((await rateLimitShared(`test:indep-a:${stamp}`, 1, 60_000)).allowed).toBe(true);
    expect((await rateLimitShared(`test:indep-a:${stamp}`, 1, 60_000)).allowed).toBe(false);
    expect((await rateLimitShared(`test:indep-b:${stamp}`, 1, 60_000)).allowed).toBe(true);

    // Short window: the hit ages out and the key frees up again.
    const shortKey = `test:expiry:${stamp}`;
    expect((await rateLimitShared(shortKey, 1, 120)).allowed).toBe(true);
    expect((await rateLimitShared(shortKey, 1, 120)).allowed).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 160));
    expect((await rateLimitShared(shortKey, 1, 120)).allowed).toBe(true);
  });

  it("survives concurrent bursts without exceeding the limit", async () => {
    process.env.REDIS_URL = redisProbeUrl;
    const key = `test:burst:${Date.now()}`;
    const limit = 5;

    const results = await Promise.all(Array.from({ length: 20 }, () => rateLimitShared(key, limit, 60_000)));
    expect(results.filter((r) => r.allowed)).toHaveLength(limit);
  });
});
