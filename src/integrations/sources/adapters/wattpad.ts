/**
 * Wattpad adapter.
 *
 * URLs:
 *   https://www.wattpad.com/story/<id>-<slug>   → story page
 *   https://www.wattpad.com/<partId>-<slug>     → chapter page
 *
 * Data sources (all allowed by Wattpad's robots.txt):
 *  - `GET /api/v3/stories/<id>` → story metadata + the part (chapter) index.
 *  - `GET /v4/parts/<partId>?fields=group(id)` → story id for a chapter URL.
 *  - the chapter HTML page → the chapter text is server-rendered inside
 *    `div.panel-reading > pre` (one panel per page of a long chapter).
 *
 * Deliberately NOT used: `/apiv2/storytext` (the shortcut other downloaders
 * use) because Wattpad disallows `/apiv2/` for robots.
 */

import {
  collapseWhitespace,
  extractFirstElement,
  stripTags,
} from "../html";
import { cleanChapterMarkup } from "../clean";
import { languageCode } from "../languages";
import { assertAllowedUrl, fetchHtmlPage, fetchJsonPage, hostAllowlist, normalizeHttpBaseUrl, parseHostList } from "../fetch";
import {
  SourceError,
  type SourceAdapter,
  type SourceChapterContent,
  type SourceChapterRef,
  type SourceNovelBundle,
  type SourceNovelMetadata,
} from "../types";

const DEFAULT_BASE_URL = "https://www.wattpad.com";

export type WattpadAdapterOptions = {
  baseUrl?: string;
  extraHosts?: string[];
};

type UrlInfo = { storyId: string | null; chapterId: string | null };

type WattpadUser = { name?: string; username?: string; fullname?: string };

type WattpadPart = {
  id?: number;
  title?: string;
  url?: string;
  length?: number;
};

type WattpadStory = {
  id?: number;
  title?: string;
  description?: string;
  language?: string | { name?: string };
  user?: WattpadUser;
  cover?: string;
  completed?: boolean;
  mature?: boolean;
  tags?: string[];
  categories?: string[];
  parts?: WattpadPart[];
  rating?: string;
};

function analyzeUrl(url: URL): UrlInfo | null {
  const story = /^\/story\/(\d+)/.exec(url.pathname);
  if (story) return { storyId: story[1], chapterId: null };
  const chapter = /^\/(\d+)(?:-|$)/.exec(url.pathname);
  if (chapter) return { storyId: null, chapterId: chapter[1] };
  return null;
}

/** Wattpad chapter pages can split a part across several reading panels. */
function extractReadingPanels(html: string): string[] {
  const panels: string[] = [];
  let rest = html;

  for (let guard = 0; guard < 50; guard++) {
    const found = extractFirstElement(rest, (tag) => /\bpanel-reading\b/.test(tag.attrs.class ?? ""));
    if (!found) break;
    const pre = extractFirstElement(found.inner, (tag) => tag.name === "pre");
    panels.push(pre ? pre.inner : found.inner);
    rest = rest.slice(found.token.start + found.outer.length);
  }

  if (panels.length === 0) {
    const pre = extractFirstElement(html, (tag) => tag.name === "pre");
    if (pre) panels.push(pre.inner);
  }

  return panels;
}

export function createWattpadAdapter(options: WattpadAdapterOptions = {}): SourceAdapter {
  const base = normalizeHttpBaseUrl(options.baseUrl ?? process.env.WATTPAD_BASE_URL ?? DEFAULT_BASE_URL);
  const allowedHosts = hostAllowlist(base, [
    ...parseHostList(process.env.WATTPAD_EXTRA_HOSTS),
    ...(options.extraHosts ?? []),
  ]);

  const requireInfo = (url: URL): UrlInfo => {
    const info = analyzeUrl(url);
    if (!info) {
      throw new SourceError("That URL does not point at a Wattpad story.", 400, "INVALID_SOURCE_URL");
    }
    return info;
  };

  return {
    key: "wattpad",
    name: "Wattpad",
    baseUrl: base.origin,
    attribution: "Fanfic from Wattpad",
    rateLimitPerMinute: 20,

    supports: (url) =>
      (url.protocol === "http:" || url.protocol === "https:") &&
      allowedHosts.has(url.hostname.toLowerCase()) &&
      analyzeUrl(url) !== null,

    // Chapter URLs need an API round-trip to find their story, so the sync
    // helpers only support story URLs; fetchNovel resolves chapters itself.
    canonicalNovelUrl: (url) => {
      const info = requireInfo(url);
      if (!info.storyId) {
        throw new SourceError("Use a story URL to resolve the canonical Wattpad page.", 400, "INVALID_SOURCE_URL");
      }
      return new URL(`/story/${info.storyId}`, base);
    },

    externalIdFromUrl: (url) => {
      const info = requireInfo(url);
      if (!info.storyId) {
        throw new SourceError("Use a story URL to resolve the Wattpad story id.", 400, "INVALID_SOURCE_URL");
      }
      return info.storyId;
    },

    async fetchNovel(url, ctx): Promise<SourceNovelBundle> {
      assertAllowedUrl(url, allowedHosts);
      const info = requireInfo(url);

      let storyId = info.storyId;
      if (!storyId && info.chapterId) {
        const part = await fetchJsonPage<{ group?: { id?: number } }>(
          new URL(`/v4/parts/${info.chapterId}?fields=group(id)`, base),
          ctx,
          { allowedHosts },
        );
        storyId = part.group?.id ? String(part.group.id) : null;
      }
      if (!storyId) {
        throw new SourceError("Could not resolve the Wattpad story for that URL.", 404, "SOURCE_NOT_FOUND");
      }

      const story = await fetchJsonPage<WattpadStory>(
        new URL(`/api/v3/stories/${storyId}`, base),
        ctx,
        { allowedHosts },
      );
      if (!story?.id) {
        throw new SourceError("That story does not exist on Wattpad.", 404, "SOURCE_NOT_FOUND");
      }

      const author = story.user?.fullname?.trim() || story.user?.name?.trim() || null;
      const languageName =
        typeof story.language === "string" ? story.language : story.language?.name;
      const tags = [...(story.categories ?? []), ...(story.tags ?? [])]
        .map((tag) => tag.trim())
        .filter(Boolean);
      if (story.mature) tags.push("Mature");
      if (story.rating) tags.push(story.rating);

      const metadata: SourceNovelMetadata = {
        externalId: storyId,
        url: new URL(`/story/${storyId}`, base).toString(),
        title: collapseWhitespace(story.title ?? "") || "Untitled fanfic",
        altTitle: null,
        author,
        synopsis: stripTags(story.description ?? ""),
        coverUrl: story.cover ?? null,
        status: story.completed ? "Completed" : "In Progress",
        language: languageCode(languageName),
        tags,
        genres: [],
        attribution: `${author ?? "Unknown author"} · Wattpad`,
      };

      const parts = story.parts ?? [];
      if (parts.length === 0) {
        throw new SourceError("This Wattpad story has no readable parts.", 404, "SOURCE_NOT_FOUND");
      }

      const chapters: SourceChapterRef[] = parts.map((part, index) => ({
        externalId: `${storyId}:${part.id ?? index + 1}`,
        url: part.url ?? new URL(`/story/${storyId}`, base).toString(),
        title: collapseWhitespace(part.title ?? "") || `Part ${index + 1}`,
        number: index + 1,
      }));

      return { metadata, chapters };
    },

    async fetchChapter(ref, ctx): Promise<SourceChapterContent> {
      const url = new URL(ref.url);
      assertAllowedUrl(url, allowedHosts);

      const { html } = await fetchHtmlPage(url, ctx, { allowedHosts });
      const panels = extractReadingPanels(html);
      const content = cleanChapterMarkup(panels.join("\n"));

      if (stripTags(content).length === 0) {
        throw new SourceError("The chapter page had no readable text.", 502, "SOURCE_PARSE_FAILED");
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
