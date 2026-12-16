import type { Prisma, PrismaClient } from "@prisma/client";
import type { EnqueuedTaskPromise } from "meilisearch";
import { prisma } from "@/server/db/prisma";
import { novelCardInclude, toNovelCard } from "@/modules/novels/mappers";
import { getSearchClient } from "./client";
import { NOVEL_INDEX_SETTINGS, novelIndexUid, toSearchDocument, type NovelSearchDocument } from "./novel-index";

/**
 * Index synchronization.
 *
 * `reindexAll` rebuilds the live index through a temporary index + swap, so
 * readers never observe an empty or half-built index. `syncNovel` /
 * `removeNovelFromIndex` keep single documents in sync (used by the seed and,
 * later, the author studio publishing flow).
 */

const searchInclude = {
  ...novelCardInclude,
  tags: { include: { tag: true } },
} satisfies Prisma.NovelInclude;

type SearchRecord = Prisma.NovelGetPayload<{ include: typeof searchInclude }>;

const DOCUMENT_CHUNK = 500;

export type ReindexSummary =
  | { status: "indexed"; indexed: number; durationMs: number }
  | { status: "skipped"; reason: string };

function toDocument(record: SearchRecord): NovelSearchDocument {
  return toSearchDocument(toNovelCard(record), {
    altTitle: record.altTitle,
    tagNames: record.tags.map((entry) => entry.tag.name),
    tagSlugs: record.tags.map((entry) => entry.tag.slug),
    ownerId: record.ownerId,
    trendingScore: record.trendingScore,
  });
}

async function loadDocuments(db: PrismaClient): Promise<NovelSearchDocument[]> {
  const records = await db.novel.findMany({
    where: { deletedAt: null, visibility: "PUBLIC", status: { not: "DRAFT" } },
    include: searchInclude,
  });
  return records.map(toDocument);
}

async function waitFor(client: NonNullable<ReturnType<typeof getSearchClient>>, task: EnqueuedTaskPromise) {
  const enqueued = await task;
  return client.tasks.waitForTask(enqueued.taskUid);
}

/**
 * Rebuild the search index from the database (zero-downtime swap).
 * Safe to run repeatedly; a no-op when Meilisearch is not configured.
 */
export async function reindexAll(db: PrismaClient = prisma): Promise<ReindexSummary> {
  const client = getSearchClient();
  if (!client) return { status: "skipped", reason: "MEILI_HOST is not configured" };

  const startedAt = Date.now();
  const liveUid = novelIndexUid();
  const tmpUid = `${liveUid}_tmp`;

  try {
    const documents = await loadDocuments(db);

    await client.deleteIndexIfExists(tmpUid);
    await waitFor(client, client.createIndex(tmpUid, { primaryKey: "id" }));

    const tmp = client.index<NovelSearchDocument>(tmpUid);
    await waitFor(client, tmp.updateSettings(NOVEL_INDEX_SETTINGS));

    for (let i = 0; i < documents.length; i += DOCUMENT_CHUNK) {
      const chunk = documents.slice(i, i + DOCUMENT_CHUNK);
      await waitFor(client, tmp.addDocuments(chunk, { primaryKey: "id" }));
    }

    // The swap needs both indexes to exist; create an empty live index on
    // first run so the swap still works.
    try {
      await client.getIndex(liveUid);
    } catch {
      await waitFor(client, client.createIndex(liveUid, { primaryKey: "id" }));
    }

    // The client's `IndexSwap` type marks `rename` as required (it targets
    // newer servers), but Meilisearch v1.12 rejects unknown fields — send
    // only `indexes`, which every v1.x server accepts.
    const swapPayload = [{ indexes: [tmpUid, liveUid] }] as unknown as Parameters<typeof client.swapIndexes>[0];
    await waitFor(client, client.swapIndexes(swapPayload));
    await client.deleteIndexIfExists(tmpUid);

    return { status: "indexed", indexed: documents.length, durationMs: Date.now() - startedAt };
  } catch (err) {
    // Leave no stray temp index behind on failure.
    await client.deleteIndexIfExists(tmpUid).catch(() => false);
    throw err;
  }
}

/** Upsert (or remove) a single novel in the live index. */
export async function syncNovel(novelId: string, opts: { wait?: boolean } = {}): Promise<void> {
  const client = getSearchClient();
  if (!client) return;

  const record = await prisma.novel.findFirst({
    where: { id: novelId, deletedAt: null, visibility: "PUBLIC", status: { not: "DRAFT" } },
    include: searchInclude,
  });

  const index = client.index<NovelSearchDocument>(novelIndexUid());
  const enqueued = record
    ? index.addDocuments([toDocument(record)], { primaryKey: "id" })
    : index.deleteDocuments([novelId]);

  if (opts.wait) await enqueued.waitTask();
  else await enqueued;
}

/** Drop a novel from the live index (soft delete / visibility change). */
export async function removeNovelFromIndex(novelId: string, opts: { wait?: boolean } = {}): Promise<void> {
  const client = getSearchClient();
  if (!client) return;

  const enqueued = client.index<NovelSearchDocument>(novelIndexUid()).deleteDocuments([novelId]);
  if (opts.wait) await enqueued.waitTask();
  else await enqueued;
}
