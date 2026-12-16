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
 * sequentially with a long delay (AO3_FETCH_DELAY_MS, default 20s) and the
 * sync stops cleanly on a 429. Progress is resumable: SourceRecord dedupes
 * per work, so the next run continues where this one stopped.
 */

import { prisma } from "@/server/db/prisma";
import { logger } from "@/server/observability/logger";
import { slugify } from "@/lib/slug";
import { uniqueNovelSlug } from "@/modules/novels/authoring";
import { enqueueNovelSync } from "@/server/queues/search-sync";
import { parseAo3WorkListing, ao3TagPath } from "@/integrations/sources/adapters/ao3";
import {
  fetchHtmlPage,
  hostAllowlist,
  normalizeHttpBaseUrl,
  parseHostList,
} from "@/integrations/sources/fetch";
import { SourceError, type FetchLike, type SourceNovelMetadata } from "@/integrations/sources/types";
import {
  buildNovelDescription,
  buildSynopsis,
  clampText,
  detectAdult,
  detectOriginalLanguage,
  mapSourceStatus,
  partitionTaxonomy,
  uniqueBySlug,
} from "@/modules/sources/mapping";

const DEFAULT_BASE_URL = "https://archiveofourown.org";
const DEFAULT_TAGS = ["M/M", "F/F", "F/M", "Gen", "Multi", "Other"];
const DEFAULT_DELAY_MS = 15_000;

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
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

async function persistExternalReference(
  sourceId: string,
  metadata: SourceNovelMetadata,
  knownGenres: ReadonlyArray<{ id: string; slug: string }>,
): Promise<{ id: string } | null> {
  const existing = await prisma.sourceRecord.findUnique({
    where: {
      sourceId_externalId_kind: { sourceId, externalId: metadata.externalId, kind: "novel" },
    },
  });
  if (existing) return null;

  const taxonomy = partitionTaxonomy(
    [...metadata.genres, ...metadata.tags],
    new Set(knownGenres.map((genre) => genre.slug)),
  );
  const genreRows = knownGenres.filter((genre) =>
    taxonomy.genres.some((name) => slugify(name) === genre.slug),
  );
  const tagNames = uniqueBySlug(taxonomy.tags);

  const title = clampText(metadata.title, 200);
  const slug = await uniqueNovelSlug(title);
  const now = new Date();
  const payload = {
    title,
    author: metadata.author,
    url: metadata.url,
    tags: metadata.tags.slice(0, 50),
    status: metadata.status,
    language: metadata.language,
    externalReference: true,
  };

  const novel = await prisma.$transaction(
    async (tx) => {
      const created = await tx.novel.create({
        data: {
          title,
          slug,
          synopsis: buildSynopsis({
            synopsis: metadata.synopsis,
            sourceName: "AO3",
            author: metadata.author,
          }),
          description: buildNovelDescription({
            sourceName: "AO3",
            sourceUrl: metadata.url,
            author: metadata.author,
            attribution: metadata.attribution,
            storedChapterText: false,
          }),
          origin: "EXTERNAL_REFERENCE",
          status: mapSourceStatus(metadata.status),
          visibility: "PUBLIC",
          language: metadata.language ?? "en",
          originalLanguage: detectOriginalLanguage([...metadata.genres, ...metadata.tags]),
          isAdult: detectAdult([...metadata.genres, ...metadata.tags, title]),
          sourceUrl: metadata.url,
          publishedAt: now,
          genres:
            genreRows.length > 0
              ? { create: genreRows.map((genre) => ({ genre: { connect: { id: genre.id } } })) }
              : undefined,
          tags:
            tagNames.length > 0
              ? {
                  create: tagNames.map((name) => ({
                    tag: {
                      connectOrCreate: {
                        where: { slug: slugify(name) },
                        create: { name, slug: slugify(name) },
                      },
                    },
                  })),
                }
              : undefined,
        },
      });

      await tx.sourceRecord.create({
        data: { sourceId, externalId: metadata.externalId, kind: "novel", payload },
      });

      await tx.novelSource.create({
        data: {
          novelId: created.id,
          sourceId,
          sourceNovelId: metadata.externalId,
          sourceUrl: metadata.url,
          attribution: metadata.attribution,
          permissionKey: "metadata",
          lastSyncedAt: now,
        },
      });

      await tx.importRecord.create({
        data: {
          sourceId,
          novelId: created.id,
          type: "METADATA_ONLY",
          status: "COMPLETED",
          rightsConfirmed: false,
          stats: { url: metadata.url },
        },
      });

      return created;
    },
    { timeout: 30_000, maxWait: 10_000 },
  );

  void enqueueNovelSync(novel.id).catch(() => undefined);
  return { id: novel.id };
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
  const base = normalizeHttpBaseUrl(process.env.AO3_BASE_URL ?? DEFAULT_BASE_URL);
  const allowedHosts = hostAllowlist(base, parseHostList(process.env.AO3_EXTRA_HOSTS));
  const fetchImpl = options.fetchImpl ?? fetch;
  const tags = options.tags && options.tags.length > 0 ? options.tags : DEFAULT_TAGS;
  const delayMs = options.delayMs ?? Number(process.env.AO3_FETCH_DELAY_MS ?? DEFAULT_DELAY_MS);
  const maxPages = options.maxPages ?? 40;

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
    const page = Math.floor(pageIndex / tags.length) + 1;
    const listingUrl = new URL(`/tags/${ao3TagPath(tag)}/works`, base);
    listingUrl.searchParams.set("page", String(page));

    let html: string;
    try {
      const fetched = await fetchHtmlPage(
        listingUrl,
        {
          fetch: fetchImpl,
          userAgent: process.env.SOURCE_USER_AGENT?.trim() || undefined,
          timeoutMs: 30_000,
        },
        { allowedHosts, maxBytes: 10_000_000 },
      );
      html = fetched.html;
      result.pagesFetched += 1;
    } catch (err) {
      if (err instanceof SourceError && err.httpStatus === 429) {
        result.stoppedReason = "rate_limited";
        logger.warn("ao3_catalog_rate_limited", { url: listingUrl.toString() });
      } else {
        result.stoppedReason = "fetch_failed";
        logger.warn("ao3_catalog_fetch_failed", {
          url: listingUrl.toString(),
          error: err instanceof Error ? err.message : String(err),
        });
      }
      break;
    }

    const items = parseAo3WorkListing(html, listingUrl);
    if (items.length === 0) {
      result.stoppedReason = "empty_listing";
      break;
    }

    for (const metadata of items) {
      if (existing + result.imported >= options.targetCount) break;
      try {
        const created = await persistExternalReference(source.id, metadata, knownGenres);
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
