import { Meilisearch } from "meilisearch";

/**
 * Lazy Meilisearch client.
 *
 * Returns `null` when `MEILI_HOST` is not configured so callers can fall
 * back to database-backed search instead of failing the request.
 */

let cached: Meilisearch | null | undefined;

export function getSearchClient(): Meilisearch | null {
  if (cached !== undefined) return cached;

  const host = process.env.MEILI_HOST?.trim();
  if (!host) {
    cached = null;
    return cached;
  }

  const apiKey = process.env.MEILI_MASTER_KEY?.trim();
  cached = new Meilisearch({ host, ...(apiKey ? { apiKey } : {}) });
  return cached;
}

/** Reset the cached client (tests / env changes). */
export function resetSearchClient(): void {
  cached = undefined;
}
