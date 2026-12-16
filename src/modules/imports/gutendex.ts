/**
 * Public-domain catalog import (Project Gutenberg).
 *
 * Two providers, one persistence path:
 *  - Gutendex (https://gutendex.com) serves the Gutenberg catalog + text links.
 *    Used by the admin import endpoints and tried first by the bootstrap.
 *  - Direct gutenberg.org text downloads for a curated list of classics, as a
 *    fallback when Gutendex is unreachable (it can be slow from some hosts).
 *
 * Public-domain only: importing full text here is legal (unlike fanfic
 * sources, which stay metadata-only unless rights are confirmed).
 */

import { prisma } from "@/server/db/prisma";
import { ApiError } from "@/server/api/http";
import { logger } from "@/server/observability/logger";
import { slugify } from "@/lib/slug";
import {
  recomputeNovelStats,
  uniqueChapterSlug,
  uniqueNovelSlug,
} from "@/modules/novels/authoring";
import { enqueueNovelSync } from "@/server/queues/search-sync";
import type { FetchLike } from "@/integrations/sources/types";
import {
  countWords,
  matchGenres,
  pickTextUrl,
  plainTextToHtml,
  splitIntoChapters,
  stripGutenbergBoilerplate,
} from "./gutendex-text";

export * from "./gutendex-text";

export const GUTENDEX_BASE_URL = "https://gutendex.com";
export const GUTENBERG_BASE_URL = "https://www.gutenberg.org";
const IMPORT_USER_AGENT = "NovelVerse/1.0 (+https://novelverse.app; public-domain import)";
const MAX_TEXT_BYTES = 20_000_000;

export type GutendexBook = {
  id: number;
  title: string;
  authors?: Array<{ name: string }>;
  summaries?: string[];
  subjects?: string[];
  bookshelves?: string[];
  languages?: string[];
  formats?: Record<string, string>;
  download_count?: number;
};

type GutendexListResponse = { count?: number; next?: string | null; results?: GutendexBook[] };

// ---------------------------------------------------------------------------
// Network
// ---------------------------------------------------------------------------

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(url: string, fetchImpl: FetchLike, timeoutMs = 20_000): Promise<Response> {
  return fetchImpl(url, {
    headers: { "user-agent": IMPORT_USER_AGENT, accept: "*/*" },
    signal: AbortSignal.timeout(timeoutMs),
  });
}

export async function fetchGutendexBook(
  gutendexId: number,
  fetchImpl: FetchLike = fetch,
): Promise<GutendexBook> {
  const res = await fetchWithTimeout(`${GUTENDEX_BASE_URL}/books/${gutendexId}`, fetchImpl);
  if (res.status === 404) throw ApiError.notFound("Gutendex book not found.");
  if (!res.ok) throw new ApiError(502, "UPSTREAM_ERROR", `Gutendex request failed (${res.status}).`);
  return (await res.json()) as GutendexBook;
}

/** Most popular English books on Gutendex (public domain). */
export async function fetchGutendexPopularBooks(
  options: { page?: number; limit?: number; fetchImpl?: FetchLike } = {},
): Promise<GutendexBook[]> {
  const page = options.page ?? 1;
  const limit = options.limit ?? 32;
  const fetchImpl = options.fetchImpl ?? fetch;

  const load = async (sort: string | null): Promise<GutendexBook[]> => {
    const url = new URL(`${GUTENDEX_BASE_URL}/books`);
    url.searchParams.set("languages", "en");
    if (sort) url.searchParams.set("sort", sort);
    url.searchParams.set("page", String(page));

    const res = await fetchWithTimeout(url.toString(), fetchImpl, 30_000);
    if (!res.ok) throw new ApiError(502, "UPSTREAM_ERROR", `Gutendex listing failed (${res.status}).`);
    const data = (await res.json()) as GutendexListResponse;
    return data.results ?? [];
  };

  let results: GutendexBook[];
  try {
    results = await load("popular");
  } catch {
    // Some Gutendex deployments reject the sort param; the default order is
    // still a usable catalog listing.
    results = await load(null);
  }

  return results.slice(0, limit);
}

// ---------------------------------------------------------------------------
// Sources
// ---------------------------------------------------------------------------

export async function ensureGutendexSource() {
  return prisma.source.upsert({
    where: { key: "gutendex" },
    update: {},
    create: {
      key: "gutendex",
      name: "Gutendex (Project Gutenberg)",
      baseUrl: GUTENDEX_BASE_URL,
      adapter: "gutendex",
      status: "ACTIVE",
      enabled: true,
      attribution: "Project Gutenberg via Gutendex",
      rateLimitPerMinute: 30,
    },
  });
}

export async function ensureGutenbergSource() {
  return prisma.source.upsert({
    where: { key: "gutenberg" },
    update: {},
    create: {
      key: "gutenberg",
      name: "Project Gutenberg",
      baseUrl: GUTENBERG_BASE_URL,
      adapter: "gutenberg",
      status: "ACTIVE",
      enabled: true,
      attribution: "Project Gutenberg (public domain)",
      rateLimitPerMinute: 30,
    },
  });
}

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

export type ImportGutendexBookResult = {
  novel: { id: string; slug: string; title: string };
  chaptersImported: number;
};

type PersistBookInput = {
  sourceId: string;
  externalId: string;
  title: string;
  synopsis: string;
  provenance: string;
  language: string;
  subjects: string[];
  text: string;
  maxChapters: number;
  ownerId: string | null;
  userId: string | null;
  payload: Record<string, unknown>;
};

/** Shared write path: chapters, taxonomy, SourceRecord and ImportRecord. */
async function persistImportedBook(input: PersistBookInput): Promise<ImportGutendexBookResult> {
  const raw = stripGutenbergBoilerplate(input.text);
  if (raw.length < 500) throw ApiError.badRequest("Downloaded text is too small to import.");

  const chapters = splitIntoChapters(raw, input.maxChapters);
  if (chapters.length === 0) throw ApiError.badRequest("Could not split book into chapters.");

  const title = input.title.slice(0, 200);
  const slug = await uniqueNovelSlug(title);

  const knownGenres = await prisma.genre.findMany({ select: { id: true, slug: true } });
  const { genreIds, tags } = matchGenres(input.subjects, knownGenres);

  const chapterRows: Array<{
    number: number;
    title: string;
    slug: string;
    content: string;
    wordCount: number;
  }> = [];
  for (let i = 0; i < chapters.length; i++) {
    const chapter = chapters[i];
    chapterRows.push({
      number: i + 1,
      title: chapter.title.slice(0, 200),
      slug: await uniqueChapterSlug(`${title}-${chapter.title}-${i + 1}`),
      content: plainTextToHtml(chapter.content),
      wordCount: countWords(chapter.content),
    });
  }

  const now = new Date();
  const novel = await prisma.$transaction(
    async (tx) => {
      const created = await tx.novel.create({
        data: {
          title,
          slug,
          synopsis: input.synopsis.slice(0, 2000),
          description: input.provenance.slice(0, 5000),
          language: input.language.slice(0, 12),
          origin: "AUTHORIZED_IMPORT",
          status: "ONGOING",
          visibility: "PUBLIC",
          publishedAt: now,
          ownerId: input.ownerId,
          genres:
            genreIds.length > 0
              ? { create: genreIds.map((id) => ({ genre: { connect: { id } } })) }
              : undefined,
          tags:
            tags.length > 0
              ? {
                  create: tags.map((name) => ({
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

      await tx.chapter.createMany({
        data: chapterRows.map((chapter) => ({
          novelId: created.id,
          number: chapter.number,
          title: chapter.title,
          slug: chapter.slug,
          content: chapter.content,
          wordCount: chapter.wordCount,
          status: "PUBLISHED",
          publishedAt: now,
        })),
      });

      await tx.sourceRecord.create({
        data: {
          sourceId: input.sourceId,
          externalId: input.externalId,
          kind: "novel",
          payload: input.payload as object,
        },
      });

      await tx.importRecord.create({
        data: {
          sourceId: input.sourceId,
          novelId: created.id,
          userId: input.userId,
          type: "CONTENT",
          status: "COMPLETED",
          // Project Gutenberg texts are public domain.
          rightsConfirmed: true,
          stats: { chaptersImported: chapterRows.length, externalId: input.externalId },
        },
      });

      return created;
    },
    { timeout: 60_000, maxWait: 10_000 },
  );

  await recomputeNovelStats(novel.id);
  void enqueueNovelSync(novel.id).catch(() => undefined);

  return {
    novel: { id: novel.id, slug: novel.slug, title: novel.title },
    chaptersImported: chapterRows.length,
  };
}

// ---------------------------------------------------------------------------
// Gutendex import
// ---------------------------------------------------------------------------

export type ImportGutendexBookOptions = {
  gutendexId: number;
  maxChapters?: number;
  ownerId?: string | null;
  userId?: string | null;
  fetchImpl?: FetchLike;
};

export async function importGutendexBook(
  options: ImportGutendexBookOptions,
): Promise<ImportGutendexBookResult> {
  const { gutendexId, maxChapters = 60, ownerId = null, userId = null, fetchImpl = fetch } = options;

  const source = await ensureGutendexSource();
  const existing = await prisma.sourceRecord.findUnique({
    where: { sourceId_externalId_kind: { sourceId: source.id, externalId: String(gutendexId), kind: "novel" } },
  });
  if (existing) throw ApiError.conflict("This Gutendex book has already been imported.");

  const book = await fetchGutendexBook(gutendexId, fetchImpl);
  const textUrl = pickTextUrl(book.formats);
  if (!textUrl) throw ApiError.badRequest("No plain-text format available for this book.");

  const textRes = await fetchWithTimeout(textUrl, fetchImpl, 30_000);
  if (!textRes.ok) {
    throw new ApiError(502, "UPSTREAM_ERROR", `Could not download book text (${textRes.status}).`);
  }
  const text = await textRes.text();

  const authorNames = (book.authors ?? []).map((author) => author.name).join(", ");
  const synopsis =
    book.summaries?.[0] ??
    `Public-domain work by ${authorNames || "Unknown author"}, imported from Project Gutenberg (Gutendex #${book.id}).`;

  return persistImportedBook({
    sourceId: source.id,
    externalId: String(book.id),
    title: book.title,
    synopsis,
    provenance: `Source: Project Gutenberg (Gutendex #${book.id}). Public domain. Authors: ${authorNames || "Unknown"}.`,
    language: book.languages?.[0] ?? "en",
    subjects: [...(book.subjects ?? []), ...(book.bookshelves ?? [])],
    text,
    maxChapters,
    ownerId,
    userId,
    payload: {
      title: book.title,
      authors: book.authors,
      gutendexId: book.id,
      subjects: (book.subjects ?? []).slice(0, 20),
    },
  });
}

// ---------------------------------------------------------------------------
// Direct Gutenberg fallback
// ---------------------------------------------------------------------------

export type CuratedGutenbergBook = {
  id: number;
  title: string;
  author: string;
  subjects: string[];
};

/** Classic public-domain novels, safe to import in the US/AU/EU. */
export const CURATED_GUTENBERG_BOOKS: CuratedGutenbergBook[] = [
  { id: 1342, title: "Pride and Prejudice", author: "Jane Austen", subjects: ["Romance", "Fiction", "Historical"] },
  { id: 84, title: "Frankenstein; Or, The Modern Prometheus", author: "Mary Wollstonecraft Shelley", subjects: ["Horror", "Science Fiction"] },
  { id: 2701, title: "Moby Dick; Or, The Whale", author: "Herman Melville", subjects: ["Adventure", "Fiction"] },
  { id: 11, title: "Alice's Adventures in Wonderland", author: "Lewis Carroll", subjects: ["Fantasy", "Children's Fiction"] },
  { id: 1661, title: "The Adventures of Sherlock Holmes", author: "Arthur Conan Doyle", subjects: ["Mystery", "Detective Fiction"] },
  { id: 98, title: "A Tale of Two Cities", author: "Charles Dickens", subjects: ["Historical Fiction"] },
  { id: 174, title: "The Picture of Dorian Gray", author: "Oscar Wilde", subjects: ["Horror", "Fiction"] },
  { id: 345, title: "Dracula", author: "Bram Stoker", subjects: ["Horror", "Gothic Fiction"] },
  { id: 36, title: "The War of the Worlds", author: "H. G. Wells", subjects: ["Science Fiction"] },
  { id: 120, title: "Treasure Island", author: "Robert Louis Stevenson", subjects: ["Adventure"] },
  { id: 16, title: "Peter Pan", author: "J. M. Barrie", subjects: ["Fantasy"] },
  { id: 2600, title: "War and Peace", author: "Leo Tolstoy", subjects: ["Historical Fiction", "War"] },
];

export type ImportCatalogOptions = {
  limit?: number;
  maxChapters?: number;
  ownerId?: string | null;
  userId?: string | null;
  fetchImpl?: FetchLike;
  delayMs?: number;
};

export type ImportCatalogResult = {
  imported: number;
  skipped: number;
  failed: number;
  novelIds: string[];
};

/** Import the curated classics straight from gutenberg.org (no listing API). */
export async function importCuratedGutenbergCatalog(
  options: ImportCatalogOptions = {},
): Promise<ImportCatalogResult> {
  const limit = Math.min(Math.max(options.limit ?? 12, 1), CURATED_GUTENBERG_BOOKS.length);
  const delayMs = options.delayMs ?? 500;
  const fetchImpl = options.fetchImpl ?? fetch;

  const source = await ensureGutenbergSource();
  const result: ImportCatalogResult = { imported: 0, skipped: 0, failed: 0, novelIds: [] };

  for (const book of CURATED_GUTENBERG_BOOKS.slice(0, limit)) {
    const externalId = String(book.id);
    const existing = await prisma.sourceRecord.findUnique({
      where: { sourceId_externalId_kind: { sourceId: source.id, externalId, kind: "novel" } },
    });
    if (existing) {
      result.skipped += 1;
      continue;
    }

    try {
      const res = await fetchWithTimeout(`${GUTENBERG_BASE_URL}/ebooks/${book.id}.txt.utf-8`, fetchImpl, 30_000);
      if (!res.ok) {
        throw new ApiError(502, "UPSTREAM_ERROR", `Project Gutenberg responded ${res.status}.`);
      }
      const text = await res.text();
      if (text.length > MAX_TEXT_BYTES) throw ApiError.badRequest("Book text is too large to import.");

      const imported = await persistImportedBook({
        sourceId: source.id,
        externalId,
        title: book.title,
        synopsis: `Public-domain novel by ${book.author}, imported from Project Gutenberg (#${book.id}).`,
        provenance: `Source: Project Gutenberg (#${book.id}). Public domain. Author: ${book.author}.`,
        language: "en",
        subjects: book.subjects,
        text,
        maxChapters: options.maxChapters ?? 40,
        ownerId: options.ownerId ?? null,
        userId: options.userId ?? null,
        payload: { gutenbergId: book.id, title: book.title, author: book.author },
      });

      result.imported += 1;
      result.novelIds.push(imported.novel.id);
    } catch (err) {
      result.failed += 1;
      logger.warn("gutenberg_import_failed", {
        gutenbergId: book.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }

    if (delayMs > 0) await sleep(delayMs);
  }

  return result;
}

// ---------------------------------------------------------------------------
// Gutendex bulk sync
// ---------------------------------------------------------------------------

export type SyncGutendexOptions = ImportCatalogOptions;

export type SyncGutendexResult = ImportCatalogResult;

/** Import up to `limit` popular public-domain books, tolerating failures. */
export async function syncGutendexCatalog(
  options: SyncGutendexOptions = {},
): Promise<SyncGutendexResult> {
  const limit = Math.min(Math.max(options.limit ?? 12, 1), 50);
  const delayMs = options.delayMs ?? 500;

  const books = (
    await fetchGutendexPopularBooks({ limit: limit * 2, fetchImpl: options.fetchImpl })
  ).filter((book) => pickTextUrl(book.formats));

  const result: SyncGutendexResult = { imported: 0, skipped: 0, failed: 0, novelIds: [] };

  for (const book of books) {
    if (result.imported + result.skipped >= limit) break;

    try {
      const imported = await importGutendexBook({
        gutendexId: book.id,
        maxChapters: options.maxChapters ?? 40,
        ownerId: options.ownerId ?? null,
        userId: options.userId ?? null,
        fetchImpl: options.fetchImpl,
      });
      result.imported += 1;
      result.novelIds.push(imported.novel.id);
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        result.skipped += 1;
      } else {
        result.failed += 1;
        logger.warn("gutendex_import_failed", {
          gutendexId: book.id,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    }

    if (delayMs > 0) await sleep(delayMs);
  }

  return result;
}
