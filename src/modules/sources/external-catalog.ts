/**
 * Shared write path for "external reference" catalog entries.
 *
 * An external reference is a Novel with `origin: EXTERNAL_REFERENCE`:
 * metadata, attribution and a link to the source only. Chapter text is never
 * stored here. Used by the AO3 and Fiction.live catalog syncs.
 */

import { prisma } from "@/server/db/prisma";
import type { Prisma } from "@prisma/client";
import { slugify } from "@/lib/slug";
import { uniqueNovelSlug } from "@/modules/novels/authoring";
import { enqueueNovelSync } from "@/server/queues/search-sync";
import {
  buildNovelDescription,
  buildSynopsis,
  clampText,
  detectAdult,
  detectOriginalLanguage,
  mapSourceStatus,
  partitionTaxonomy,
  uniqueBySlug,
} from "./mapping";

export type ExternalReferenceInput = {
  sourceId: string;
  /** Short display name, e.g. "AO3" or "Fiction.live". */
  sourceName: string;
  externalId: string;
  sourceUrl: string;
  title: string;
  author: string | null;
  synopsis: string;
  coverUrl?: string | null;
  /** Raw status text from the source. */
  status: string | null;
  language: string | null;
  rawTags: string[];
  attribution: string;
  payload: Prisma.InputJsonObject;
};

/** Only absolute http(s) covers are stored; hotlink junk is dropped. */
function httpUrlOrNull(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "http:" || url.protocol === "https:" ? url.toString() : null;
  } catch {
    return null;
  }
}

/**
 * Create the catalog entry and its provenance rows, or return null when the
 * work was already imported (SourceRecord is unique per source + external id).
 */
export async function persistExternalReference(
  input: ExternalReferenceInput,
  knownGenres: ReadonlyArray<{ id: string; slug: string }>,
): Promise<{ id: string } | null> {
  const existing = await prisma.sourceRecord.findUnique({
    where: {
      sourceId_externalId_kind: {
        sourceId: input.sourceId,
        externalId: input.externalId,
        kind: "novel",
      },
    },
  });
  if (existing) return null;

  const taxonomy = partitionTaxonomy(
    input.rawTags,
    new Set(knownGenres.map((genre) => genre.slug)),
  );
  const genreRows = knownGenres.filter((genre) =>
    taxonomy.genres.some((name) => slugify(name) === genre.slug),
  );
  const tagNames = uniqueBySlug(taxonomy.tags);

  const title = clampText(input.title, 200);
  const slug = await uniqueNovelSlug(title);
  const now = new Date();

  const novel = await prisma.$transaction(
    async (tx) => {
      const created = await tx.novel.create({
        data: {
          title,
          slug,
          synopsis: buildSynopsis({
            synopsis: input.synopsis,
            sourceName: input.sourceName,
            author: input.author,
          }),
          description: buildNovelDescription({
            sourceName: input.sourceName,
            sourceUrl: input.sourceUrl,
            author: input.author,
            attribution: input.attribution,
            storedChapterText: false,
          }),
          origin: "EXTERNAL_REFERENCE",
          status: mapSourceStatus(input.status),
          visibility: "PUBLIC",
          language: input.language ?? "en",
          originalLanguage: detectOriginalLanguage(input.rawTags),
          isAdult: detectAdult([...input.rawTags, title]),
          coverUrl: httpUrlOrNull(input.coverUrl),
          sourceUrl: input.sourceUrl,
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
        data: {
          sourceId: input.sourceId,
          externalId: input.externalId,
          kind: "novel",
          payload: input.payload,
        },
      });

      await tx.novelSource.create({
        data: {
          novelId: created.id,
          sourceId: input.sourceId,
          sourceNovelId: input.externalId,
          sourceUrl: input.sourceUrl,
          attribution: input.attribution,
          permissionKey: "metadata",
          lastSyncedAt: now,
        },
      });

      await tx.importRecord.create({
        data: {
          sourceId: input.sourceId,
          novelId: created.id,
          type: "METADATA_ONLY",
          status: "COMPLETED",
          rightsConfirmed: false,
          stats: { url: input.sourceUrl },
        },
      });

      return created;
    },
    { timeout: 30_000, maxWait: 10_000 },
  );

  void enqueueNovelSync(novel.id).catch(() => undefined);
  return { id: novel.id };
}
