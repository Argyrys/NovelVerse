/**
 * Fiction.live metadata catalog sync.
 *
 * Fiction.live is a fanfic/quest web-fiction platform. Its explore endpoints
 * return genre-grouped story summaries (title, author, tags, summary, cover,
 * rating, status) in a single JSON response per endpoint, which makes it a
 * cheap way to grow the catalog when AO3 is unreachable.
 *
 * Entries are EXTERNAL_REFERENCE novels: metadata + attribution + link only.
 */

import { prisma } from "@/server/db/prisma";
import { logger } from "@/server/observability/logger";
import { stripTags } from "@/integrations/sources/html";
import { languageCode } from "@/integrations/sources/languages";
import {
  fetchJsonPage,
  hostAllowlist,
  normalizeHttpBaseUrl,
  parseHostList,
} from "@/integrations/sources/fetch";
import type { FetchLike } from "@/integrations/sources/types";
import { persistExternalReference } from "@/modules/sources/external-catalog";

const DEFAULT_BASE_URL = "https://fiction.live";
const EXPLORE_ENDPOINTS = [
  "/api/anonkun/explore",
  "/api/anonkun/explore/trending",
  "/api/anonkun/explore/allTime",
  "/api/anonkun/explore/niche",
];

type FictionLiveStorySummary = {
  _id?: string;
  t?: string;
  d?: string;
  ta?: string[];
  u?: Array<{ n?: string }>;
  i?: string[];
  contentRating?: string;
  storyStatus?: string;
  lang?: string;
};

export async function ensureFictionLiveCatalogSource() {
  return prisma.source.upsert({
    where: { key: "fictionlive" },
    update: {},
    create: {
      key: "fictionlive",
      name: "Fiction.live",
      baseUrl: DEFAULT_BASE_URL,
      adapter: "fictionlive",
      status: "ACTIVE",
      enabled: true,
      attribution: "Metadata and links from Fiction.live",
      rateLimitPerMinute: 20,
    },
  });
}

export type SyncFictionLiveCatalogOptions = {
  targetCount: number;
  existingCount?: number;
  fetchImpl?: FetchLike;
};

export type SyncFictionLiveCatalogResult = {
  imported: number;
  skipped: number;
  failed: number;
  endpointsRead: number;
  novelIds: string[];
};

export async function syncFictionLiveCatalog(
  options: SyncFictionLiveCatalogOptions,
): Promise<SyncFictionLiveCatalogResult> {
  const base = normalizeHttpBaseUrl(process.env.FICTIONLIVE_BASE_URL ?? DEFAULT_BASE_URL);
  const allowedHosts = hostAllowlist(base, parseHostList(process.env.FICTIONLIVE_EXTRA_HOSTS));
  const fetchImpl = options.fetchImpl ?? fetch;

  const source = await ensureFictionLiveCatalogSource();
  const knownGenres = await prisma.genre.findMany({ select: { id: true, slug: true } });

  const existing = options.existingCount ?? (await prisma.novel.count());
  const result: SyncFictionLiveCatalogResult = {
    imported: 0,
    skipped: 0,
    failed: 0,
    endpointsRead: 0,
    novelIds: [],
  };
  if (existing >= options.targetCount) return result;

  // One explore page is a list of `{ genre: story[] }` groups.
  const stories = new Map<string, FictionLiveStorySummary>();
  for (const endpoint of EXPLORE_ENDPOINTS) {
    if (existing + result.imported >= options.targetCount) break;

    let groups: Array<Record<string, FictionLiveStorySummary[]>>;
    try {
      groups = await fetchJsonPage<Array<Record<string, FictionLiveStorySummary[]>>>(
        new URL(endpoint, base),
        { fetch: fetchImpl, timeoutMs: 20_000 },
        { allowedHosts },
      );
      result.endpointsRead += 1;
    } catch (err) {
      logger.warn("fictionlive_catalog_fetch_failed", {
        endpoint,
        error: err instanceof Error ? err.message : String(err),
      });
      continue;
    }

    for (const group of Array.isArray(groups) ? groups : []) {
      for (const list of Object.values(group ?? {})) {
        for (const story of Array.isArray(list) ? list : []) {
          if (story?._id && !stories.has(story._id)) stories.set(story._id, story);
        }
      }
    }
  }

  for (const story of stories.values()) {
    if (existing + result.imported >= options.targetCount) break;
    const id = story._id as string;
    const author = story.u?.map((user) => user.n).filter(Boolean).join(", ") || null;
    const rawTags = [...(story.ta ?? []), ...(story.contentRating ? [story.contentRating] : [])];
    const sourceUrl = `${base.origin}/stories/-/${id}`;

    try {
      const created = await persistExternalReference(
        {
          sourceId: source.id,
          sourceName: "Fiction.live",
          externalId: id,
          sourceUrl,
          title: story.t ?? "Untitled story",
          author,
          synopsis: stripTags(story.d ?? ""),
          coverUrl: story.i?.[0] ?? null,
          status: story.storyStatus ?? null,
          language: languageCode(story.lang),
          rawTags,
          attribution: `${author ?? "Unknown author"} · Fiction.live`,
          payload: {
            title: story.t,
            author,
            url: sourceUrl,
            tags: rawTags.slice(0, 50),
            coverUrl: story.i?.[0] ?? null,
            externalReference: true,
          },
        },
        knownGenres,
      );

      if (created) {
        result.imported += 1;
        result.novelIds.push(created.id);
      } else {
        result.skipped += 1;
      }
    } catch (err) {
      result.failed += 1;
      logger.warn("fictionlive_catalog_item_failed", {
        storyId: id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return result;
}
