/**
 * Source adapter registry.
 *
 * Adapters are created lazily (they read configuration such as
 * `MTL_BASE_URL` when instantiated) and cached per key. Add new sources by
 * registering a factory here; the `Source.adapter` column stores the key.
 */

import { createMtlAdapter } from "./adapters/mtl";
import { createAo3Adapter } from "./adapters/ao3";
import { createEfictionAdapter } from "./adapters/efiction";
import { createFictionLiveAdapter } from "./adapters/fictionlive";
import { createWattpadAdapter } from "./adapters/wattpad";
import type { SourceAdapter } from "./types";

const ADAPTER_FACTORIES: Record<string, () => SourceAdapter> = {
  ao3: () => createAo3Adapter(),
  efiction: () => createEfictionAdapter(),
  fictionlive: () => createFictionLiveAdapter(),
  mtl: () => createMtlAdapter(),
  wattpad: () => createWattpadAdapter(),
};

const cache = new Map<string, SourceAdapter>();

/** The adapter for a source key, or null when the source is unknown. */
export function getSourceAdapter(key: string): SourceAdapter | null {
  const cached = cache.get(key);
  if (cached) return cached;

  const factory = ADAPTER_FACTORIES[key];
  if (!factory) return null;

  const adapter = factory();
  cache.set(key, adapter);
  return adapter;
}

/** Every registered adapter (instantiated on demand). */
export function listSourceAdapters(): SourceAdapter[] {
  return Object.keys(ADAPTER_FACTORIES)
    .map((key) => getSourceAdapter(key))
    .filter((adapter): adapter is SourceAdapter => adapter !== null);
}
