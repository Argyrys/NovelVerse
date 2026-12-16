/**
 * Fiction.live adapter (fanfic + quests).
 *
 * Fiction.live is a single host and exposes JSON internally (the same
 * endpoints its Angular client uses):
 *
 *   GET /api/node/<storyId>/                          → story metadata
 *   GET /api/anonkun/chapters/<storyId>/<start>/<end>/ → chapter chunks
 *
 * Story URLs come in several shapes; the id is the last non-reserved path
 * segment:
 *   https://fiction.live/stories/<slug>/<id>/home
 *   https://fiction.live/<genre>/<slug>/<id>/
 *
 * Chapters are "bookmarks" (`bm`) with a creation timestamp. A chapter's
 * content is the chunk range from its timestamp up to the next chapter's
 * (the last one ends at the story's newest chunk time, `cht`), which is
 * exactly how the site slices chapters.
 *
 * Chunks are node-typed: `chapter` (prose, HTML in `b`), `choice` (voting
 * prompt) and `readerPost` (reader chatter). Only story text is imported;
 * reader posts are skipped. Everything is still sanitized before storage.
 */

import { collapseWhitespace, stripTags } from "../html";
import { cleanChapterMarkup } from "../clean";
import { languageCode } from "../languages";
import { assertAllowedUrl, fetchJsonPage, hostAllowlist, normalizeHttpBaseUrl, parseHostList } from "../fetch";
import {
  SourceError,
  type SourceAdapter,
  type SourceChapterContent,
  type SourceChapterRef,
  type SourceNovelBundle,
  type SourceNovelMetadata,
} from "../types";

const DEFAULT_BASE_URL = "https://fiction.live";

export type FictionLiveAdapterOptions = {
  baseUrl?: string;
  extraHosts?: string[];
};

type UrlInfo = { storyId: string };

const RESERVED_SEGMENTS = new Set([
  "home", "stories", "story", "user", "users", "search", "browse", "tags", "tag",
  "settings", "login", "register", "notifications", "collection", "collections",
  "comments", "reader", "publish", "edit", "drafts", "board", "boards", "explore",
]);

function isStoryId(value: string): boolean {
  return /^[A-Za-z0-9_-]{6,}$/.test(value) && !RESERVED_SEGMENTS.has(value.toLowerCase());
}

function analyzeUrl(url: URL): UrlInfo | null {
  const segments = url.pathname.split("/").filter(Boolean);
  for (let index = segments.length - 1; index >= 0; index--) {
    if (isStoryId(segments[index])) return { storyId: segments[index] };
  }
  return null;
}

function canonicalUrlFor(url: URL, storyId: string): URL {
  const segments = url.pathname.split("/").filter(Boolean);
  const index = segments.indexOf(storyId);
  const slug = index > 0 ? segments[index - 1] : null;
  const canonical = new URL(url.origin);
  canonical.pathname =
    slug && !RESERVED_SEGMENTS.has(slug.toLowerCase())
      ? `/stories/${slug}/${storyId}`
      : `/stories/${storyId}`;
  return canonical;
}

type FictionLiveNode = {
  _id?: string;
  t?: string;
  d?: string;
  ta?: string[];
  spoilerTags?: string[];
  u?: Array<{ _id?: string; n?: string }>;
  i?: string[];
  bm?: Array<{ id?: string; title?: string; ct?: number }>;
  ct?: number;
  rt?: number;
  cht?: number;
  storyStatus?: string;
  complete?: boolean;
  contentRating?: string;
  tAge?: string;
  lang?: string;
};

type FictionLiveChunk = {
  nt?: string;
  t?: string;
  b?: string;
  ct?: number;
};

function chapterRange(
  story: FictionLiveNode,
  index: number,
): { start: number; end: number } | null {
  const bookmarks = story.bm ?? [];
  const newest = story.cht ?? (bookmarks[bookmarks.length - 1]?.ct ?? story.ct ?? 0) + 2;
  const start = bookmarks[index]?.ct;
  if (typeof start !== "number") return null;
  const next = bookmarks[index + 1]?.ct ?? newest + 2;
  const end = next - 1;
  return end >= start ? { start, end } : null;
}

function chapterUrlFor(base: URL, storyId: string, range: { start: number; end: number }): string {
  return new URL(`/api/anonkun/chapters/${storyId}/${range.start}/${range.end}/`, base).toString();
}

function parseMetadata(story: FictionLiveNode, pageUrl: URL, info: UrlInfo): SourceNovelMetadata {
  const authors = (story.u ?? []).map((author) => author.n).filter((name): name is string => Boolean(name));
  const author = authors.length > 0 ? authors.join(", ") : null;

  const tags = [...(story.ta ?? [])].map((tag) => tag.trim()).filter(Boolean);
  const rating = story.contentRating ?? story.tAge;
  if (rating) tags.push(rating);

  const rawStatus = story.storyStatus ?? (story.complete === true ? "finished" : "active");
  const status = /finish|complete/i.test(rawStatus)
    ? "Completed"
    : /hiatus|pause/i.test(rawStatus)
      ? "Hiatus"
      : "In Progress";

  return {
    externalId: info.storyId,
    url: canonicalUrlFor(pageUrl, info.storyId).toString(),
    title: collapseWhitespace(story.t ?? "") || "Untitled fanfic",
    altTitle: null,
    author,
    synopsis: stripTags(story.d ?? ""),
    coverUrl: story.i?.[0] ?? null,
    status,
    language: languageCode(story.lang),
    tags,
    genres: [],
    attribution: `${author ?? "Unknown author"} · Fiction.live`,
  };
}

export function createFictionLiveAdapter(options: FictionLiveAdapterOptions = {}): SourceAdapter {
  const base = normalizeHttpBaseUrl(options.baseUrl ?? process.env.FICTIONLIVE_BASE_URL ?? DEFAULT_BASE_URL);
  const allowedHosts = hostAllowlist(base, [
    ...parseHostList(process.env.FICTIONLIVE_EXTRA_HOSTS),
    ...(options.extraHosts ?? []),
  ]);

  const requireInfo = (url: URL): UrlInfo => {
    const info = analyzeUrl(url);
    if (!info) {
      throw new SourceError("That URL does not point at a Fiction.live story.", 400, "INVALID_SOURCE_URL");
    }
    return info;
  };

  return {
    key: "fictionlive",
    name: "Fiction.live",
    baseUrl: base.origin,
    attribution: "Fanfic from Fiction.live",
    rateLimitPerMinute: 20,

    supports: (url) =>
      (url.protocol === "http:" || url.protocol === "https:") &&
      allowedHosts.has(url.hostname.toLowerCase()) &&
      analyzeUrl(url) !== null,

    canonicalNovelUrl: (url) => {
      const info = requireInfo(url);
      return canonicalUrlFor(url, info.storyId);
    },

    externalIdFromUrl: (url) => requireInfo(url).storyId,

    async fetchNovel(url, ctx): Promise<SourceNovelBundle> {
      assertAllowedUrl(url, allowedHosts);
      const info = requireInfo(url);

      const story = await fetchJsonPage<FictionLiveNode>(
        new URL(`/api/node/${info.storyId}/`, base),
        ctx,
        { allowedHosts },
      );
      if (!story || !story._id) {
        throw new SourceError("That story does not exist on the source.", 404, "SOURCE_NOT_FOUND");
      }

      const metadata = parseMetadata(story, url, info);
      const bookmarks = story.bm ?? [];

      let chapters: SourceChapterRef[] = bookmarks.flatMap((bookmark, index) => {
        const range = chapterRange(story, index);
        if (!range) return [];
        return [
          {
            externalId: `${info.storyId}:${bookmark.id ?? index + 1}`,
            url: chapterUrlFor(base, info.storyId, range),
            title: collapseWhitespace(bookmark.title ?? "") || `Chapter ${index + 1}`,
            number: index + 1,
          },
        ];
      });

      if (chapters.length === 0) {
        const ct = story.ct ?? 0;
        const newest = story.cht ?? ct + 2;
        chapters = [
          {
            externalId: `${info.storyId}:1`,
            url: chapterUrlFor(base, info.storyId, { start: ct, end: newest + 1 }),
            title: metadata.title,
            number: 1,
          },
        ];
      }

      return { metadata, chapters };
    },

    async fetchChapter(ref, ctx): Promise<SourceChapterContent> {
      const url = new URL(ref.url);
      assertAllowedUrl(url, allowedHosts);

      const chunks = await fetchJsonPage<FictionLiveChunk[]>(url, ctx, { allowedHosts });
      if (!Array.isArray(chunks) || chunks.length === 0) {
        throw new SourceError("The chapter had no content on the source.", 502, "SOURCE_PARSE_FAILED");
      }

      const parts: string[] = [];
      for (const chunk of chunks) {
        // Appendix bookmarks are mixed into chapters; they are not story text.
        if (chunk.t?.startsWith("#special")) continue;
        // Reader chatter is not part of the story.
        if (chunk.nt === "readerPost") continue;
        if (typeof chunk.b === "string" && chunk.b.trim()) {
          parts.push(`<div>${chunk.b}</div>`);
        }
      }

      const content = cleanChapterMarkup(parts.join("<br />\n"));
      if (stripTags(content).length === 0) {
        throw new SourceError("The chapter had no readable text.", 502, "SOURCE_PARSE_FAILED");
      }

      return {
        externalId: ref.externalId,
        url: ref.url,
        title: ref.title.slice(0, 200),
        content,
      };
    },
  };
}
