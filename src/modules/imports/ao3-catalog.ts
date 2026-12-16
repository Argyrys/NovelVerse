/**
 * AO3 metadata catalog sync.
 *
 * Fills the catalog with fanfic entries from AO3 *tag listing* pages
 * (`/tags/<tag>/works?page=N`) without visiting each work. Entries are
 * EXTERNAL_REFERENCE novels: metadata + attribution + a link to the source.
 * Chapter text is never fetched or stored here (fanfic authors own it; the
 * rights-gated importer in src/modules/sources handles authorized text).
 *
 * AO3 is donor-funded and rate limits aggressively, so pages are fetched
 * sequentially with a long delay (AO3_FETCH_DELAY_MS, default 15s) and the
 * sync stops cleanly on a 429. Progress is resumable: SourceRecord dedupes
 * per work, so the next run continues where this one stopped.
 *
 * Several official AO3 front-ends exist; because some are unreachable from
 * some networks (datacenter egress), the sync tries them in order and pins
 * the first one that answers.
 */

import { prisma } from "@/server/db/prisma";
import { logger } from "@/server/observability/logger";
import { ao3TagPath, parseAo3WorkListing } from "@/integrations/sources/adapters/ao3";
import {
  fetchHtmlPage,
  hostAllowlist,
  normalizeHttpBaseUrl,
  parseHostList,
} from "@/integrations/sources/fetch";
import { SourceError, type FetchLike } from "@/integrations/sources/types";
import { persistExternalReference } from "@/modules/sources/external-catalog";

const DEFAULT_BASE_URL = "https://archiveofourown.org";
/** Official AO3 front-ends (the site advertises these as permitted hosts). */
const DEFAULT_MIRRORS = [
  "https://archiveofourown.org",
  "https://archiveofourown.gay",
  "https://ao3.org",
  "https://archiveofourown.com",
  "https://archiveofourown.net",
  "https://archive.transformativeworks.org",
];
const DEFAULT_TAGS = ["M/M", "F/F", "F/M", "Gen", "Multi", "Other"];
const DEFAULT_DELAY_MS = 15_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Official front-ends to try, primary first, deduplicated by origin. */
function candidateBases(): URL[] {
  const configured = [
    process.env.AO3_BASE_URL ?? DEFAULT_BASE_URL,
    ...(process.env.AO3_MIRRORS ?? "")
      .split(",")
      .map((value) => value.trim())
      .filter(Boolean),
    ...DEFAULT_MIRRORS,
  ];

  const seen = new Set<string>();
  const bases: URL[] = [];
  for (const raw of configured) {
    try {
      const url = normalizeHttpBaseUrl(raw);
      if (seen.has(url.origin)) continue;
      seen.add(url.origin);
      bases.push(url);
    } catch {
      // Ignore malformed mirror entries.
    }
  }
  return bases;
}

export async function ensureAo3CatalogSource() {
  return prisma.source.upsert({
    where: { key: "ao3" },
    update: {},
    create: {
      key: "ao3",
      name: "AO3 (Archive of Our Own)",
      baseUrl: DEFAULT_BASE_URL,
      adapter: "ao3",
      status: "ACTIVE",
      enabled: true,
      attribution: "Metadata and links from Archive of Our Own",
      rateLimitPerMinute: 10,
    },
  });
}

export type SyncAo3CatalogOptions = {
  /** Stop once the catalog reaches this many novels in total. */
  targetCount: number;
  existingCount?: number;
  tags?: string[];
  maxPages?: number;
  fetchImpl?: FetchLike;
  delayMs?: number;
};

export type SyncAo3CatalogResult = {
  imported: number;
  skipped: number;
  failed: number;
  pagesFetched: number;
  novelIds: string[];
  stoppedReason?: "rate_limited" | "fetch_failed" | "empty_listing";
};

export async function syncAo3Catalog(
  options: SyncAo3CatalogOptions,
): Promise<SyncAo3CatalogResult> {
  const bases = candidateBases();
  const allowedHosts = hostAllowlist(bases[0], [
    ...bases.map((candidate) => candidate.hostname),
    ...parseHostList(process.env.AO3_EXTRA_HOSTS),
  ]);
  const fetchImpl = options.fetchImpl ?? fetch;
  const tags = options.tags && options.tags.length > 0 ? options.tags : DEFAULT_TAGS;
  const delayMs = options.delayMs ?? Number(process.env.AO3_FETCH_DELAY_MS ?? DEFAULT_DELAY_MS);
  const maxPages = options.maxPages ?? 40;

  let activeBase: URL | null = null;

  /** Fetch a listing page, trying mirrors until one answers (then pinning it). */
  const fetchListing = async (tag: string, page: number): Promise<{ html: string; url: URL }> => {
    const targets = activeBase ? [activeBase] : bases;
    let lastError: unknown = null;

    for (const baseUrl of targets) {
      const listingUrl = new URL(`/tags/${ao3TagPath(tag)}/works`, baseUrl);
      listingUrl.searchParams.set("page", String(page));

      try {
        const fetched = await fetchHtmlPage(
          listingUrl,
          {
            fetch: fetchImpl,
            userAgent: process.env.SOURCE_USER_AGENT?.trim() || undefined,
            timeoutMs: 20_000,
          },
          { allowedHosts, maxBytes: 10_000_000 },
        );
        activeBase = baseUrl;
        return { html: fetched.html, url: listingUrl };
      } catch (err) {
        lastError = err;
        // Rate limiting is a real answer from AO3: stop instead of hopping.
        if (err instanceof SourceError && err.httpStatus === 429) throw err;
      }
    }

    throw lastError ?? new SourceError("No AO3 mirror responded.", 502, "SOURCE_FETCH_FAILED");
  };

  const source = await ensureAo3CatalogSource();
  const knownGenres = await prisma.genre.findMany({ select: { id: true, slug: true } });

  const existing = options.existingCount ?? (await prisma.novel.count());
  const result: SyncAo3CatalogResult = {
    imported: 0,
    skipped: 0,
    failed: 0,
    pagesFetched: 0,
    novelIds: [],
  };
  if (existing >= options.targetCount) return result;

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex++) {
    if (existing + result.imported >= options.targetCount) break;

    const tag = tags[pageIndex % tags.length];
    const pageNumber = Math.floor(pageIndex / tags.length) + 1;

    let listing: { html: string; url: URL };
    try {
      listing = await fetchListing(tag, pageNumber);
      result.pagesFetched += 1;
    } catch (err) {
      if (err instanceof SourceError && err.httpStatus === 429) {
        result.stoppedReason = "rate_limited";
        logger.warn("ao3_catalog_rate_limited", { tag, page: pageNumber });
      } else {
        result.stoppedReason = "fetch_failed";
        logger.warn("ao3_catalog_fetch_failed", {
          tag,
          page: pageNumber,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      break;
    }

    const items = parseAo3WorkListing(listing.html, listing.url);
    if (items.length === 0) {
      result.stoppedReason = "empty_listing";
      break;
    }

    for (const metadata of items) {
      if (existing + result.imported >= options.targetCount) break;
      try {
        const created = await persistExternalReference(
          {
            sourceId: source.id,
            sourceName: "AO3",
            externalId: metadata.externalId,
            sourceUrl: metadata.url,
            title: metadata.title,
            author: metadata.author,
            synopsis: metadata.synopsis,
            status: metadata.status,
            language: metadata.language,
            rawTags: [...metadata.genres, ...metadata.tags],
            attribution: metadata.attribution,
            payload: {
              title: metadata.title,
              author: metadata.author,
              url: metadata.url,
              tags: metadata.tags.slice(0, 50),
              status: metadata.status,
              language: metadata.language,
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
        logger.warn("ao3_catalog_item_failed", {
          url: metadata.url,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (delayMs > 0 && pageIndex + 1 < maxPages) await sleep(delayMs);
  }

  return result;
}
