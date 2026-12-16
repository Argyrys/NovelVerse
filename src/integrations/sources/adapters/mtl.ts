/**
 * MTL adapter (machine-translated novel/fanfic sites).
 *
 * "MTL" sites republish machine-translated chapters (often fan translations
 * of CN/KR/JP web novels and fanfics). The sites share a rough shape:
 *
 *   https://host/<novel-slug>/                     → novel page + chapter list
 *   https://host/<novel-slug>/chapter-<n>/         → chapter page
 *   https://host/novel/<id>/chapter/<n>/           → variant
 *
 * Markup differs per site, so parsing is heuristic: OpenGraph/meta tags
 * first, then common ids/classes (`chapter-content`, `entry-content`, ...),
 * then the page body. Hosts are allowlisted from `MTL_BASE_URL`
 * (plus `MTL_EXTRA_HOSTS`), and redirects are re-checked against the same
 * allowlist so an open redirect cannot turn the importer into SSRF.
 *
 * This adapter only fetches and normalizes. What may be stored (metadata vs
 * chapter text) is decided by the rights gate in `src/modules/sources/`.
 */

import {
  attrText,
  collapseWhitespace,
  extractFirstElement,
  extractLinks,
  findFirstTag,
  getDocumentTitle,
  getMetaContent,
  stripTags,
  type TagToken,
} from "../html";
import { cleanChapterMarkup } from "../clean";
import {
  assertAllowedUrl,
  fetchHtmlPage,
  hostAllowlist,
  normalizeHttpBaseUrl,
  parseHostList,
} from "../fetch";
import {
  SourceError,
  type SourceAdapter,
  type SourceChapterContent,
  type SourceChapterRef,
  type SourceNovelBundle,
  type SourceNovelMetadata,
} from "../types";

const DEFAULT_BASE_URL = "https://www.mtlnovel.com";

const CHAPTER_PATH_RE = /^(?:chapter|ch)(?:apter)?[-_]?\d+/i;
const CHAPTER_LABEL_RE = /chapter\s*[-_#:]?\s*(\d+)/i;

export type MtlAdapterOptions = {
  baseUrl?: string;
  extraHosts?: string[];
};

type UrlInfo = {
  novelUrl: URL;
  novelSegments: string[];
  externalId: string;
  isChapterUrl: boolean;
};

function textOfFirstElement(html: string, match: (tag: TagToken) => boolean): string | null {
  const found = extractFirstElement(html, match);
  if (!found) return null;
  const text = collapseWhitespace(stripTags(found.inner));
  return text.length > 0 ? text : null;
}

function firstNonEmpty(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return null;
}

function safePathname(href: string): string {
  try {
    return new URL(href).pathname;
  } catch {
    return "";
  }
}

/** Strip common site suffixes from titles ("Title - MTL Novel"). */
export function cleanTitle(raw: string): string {
  const title = collapseWhitespace(raw);
  const cleaned = title
    .replace(/\s*[|\-–—·]\s*(?:mtl\s*novel|mtlnovel|fan\s*mtl|fanmtl|read\s+free.*|free\s+web\s+novels?)\s*$/i, "")
    .trim();
  return cleaned.length > 0 ? cleaned : title;
}

function cleanAuthor(raw: string | null): string | null {
  if (!raw) return null;
  const author = collapseWhitespace(raw.replace(/^(?:by|author|writer)\s*[:\-]?\s*/i, ""));
  return author.length > 0 && author.length <= 200 ? author : null;
}

function parseChapterNumber(raw: string | null | undefined): number | null {
  if (!raw) return null;
  const match = CHAPTER_LABEL_RE.exec(raw) ?? /(\d+)/.exec(raw);
  if (!match) return null;
  const value = Number.parseInt(match[1], 10);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/** Split a URL into the canonical novel URL + a stable external id. */
function analyzeUrl(target: URL): UrlInfo | null {
  const segments = target.pathname.split("/").filter(Boolean);

  let chapterAt = -1;
  for (let i = segments.length - 1; i >= 1; i--) {
    const segment = segments[i];
    if (CHAPTER_PATH_RE.test(segment)) {
      chapterAt = i;
      break;
    }
    if (/^\d+$/.test(segment) && /^(?:chapter|ch)$/i.test(segments[i - 1])) {
      chapterAt = i - 1;
      break;
    }
  }

  const novelSegments = chapterAt >= 0 ? segments.slice(0, chapterAt) : segments;
  const externalId = novelSegments[novelSegments.length - 1];
  if (!externalId) return null;

  const novelUrl = new URL(target.origin);
  novelUrl.pathname = `/${novelSegments.join("/")}/`;

  return { novelUrl, novelSegments, externalId, isChapterUrl: chapterAt >= 0 };
}

function parseNovelMetadata(html: string, pageUrl: URL, info: UrlInfo): SourceNovelMetadata {
  const links = extractLinks(html, pageUrl);

  const title = cleanTitle(
    firstNonEmpty(
      getMetaContent(html, ["og:title", "twitter:title"]),
      textOfFirstElement(html, (tag) => tag.name === "h1"),
      getDocumentTitle(html),
    ) ?? "Untitled fanfic",
  );

  const altTitle = textOfFirstElement(html, (tag) => /alt[-_]?title/i.test(attrText(tag)));

  const author = cleanAuthor(
    firstNonEmpty(
      getMetaContent(html, ["author", "article:author"]),
      textOfFirstElement(html, (tag) => /author|writer/i.test(attrText(tag))),
      links.find((link) => /\/authors?\//i.test(safePathname(link.href)))?.text,
    ),
  );

  const synopsis =
    firstNonEmpty(
      getMetaContent(html, ["og:description", "description", "twitter:description"]),
      textOfFirstElement(html, (tag) => /summary|synopsis|description|intro/i.test(attrText(tag))),
    ) ?? "";

  const coverUrl = firstNonEmpty(
    getMetaContent(html, ["og:image", "twitter:image"]),
    findFirstTag(html, (tag) => tag.name === "img" && /cover/i.test(attrText(tag)))?.attrs.src,
  );

  const genres = new Set<string>();
  const tags = new Set<string>();
  for (const link of links) {
    if (!link.text) continue;
    const path = safePathname(link.href);
    if (/\/(?:genre|genres|category|categories)\//i.test(path)) genres.add(link.text);
    else if (/\/(?:tag|tags)\//i.test(path) || /tag/i.test(link.attrs.class ?? "")) tags.add(link.text);
  }
  for (const keyword of (getMetaContent(html, ["keywords"]) ?? "").split(",")) {
    const value = keyword.trim();
    if (value) tags.add(value);
  }

  const status = detectStatus(html);
  const host = pageUrl.hostname;

  return {
    externalId: info.externalId,
    url: pageUrl.toString(),
    title,
    altTitle,
    author,
    synopsis,
    coverUrl,
    status,
    // MTL sites serve machine-translated English text.
    language: "en",
    tags: [...tags],
    genres: [...genres],
    attribution: author ? `${author} · machine translation via ${host}` : `machine translation via ${host}`,
  };
}

function detectStatus(html: string): string | null {
  const explicit = textOfFirstElement(html, (tag) => /status/i.test(attrText(tag)));
  const fromExplicit = explicit ? /(ongoing|completed?|hiatus|dropped|paused)/i.exec(explicit)?.[1] : null;
  if (fromExplicit) return fromExplicit;

  const body = stripTags(html);
  return /status\s*[:\-]?\s*(ongoing|completed?|hiatus|dropped|paused)/i.exec(body)?.[1] ?? null;
}

function parseChapterList(html: string, pageUrl: URL, info: UrlInfo): SourceChapterRef[] {
  const links = extractLinks(html, pageUrl);
  const novelPrefix = info.novelUrl.pathname;

  type Candidate = SourceChapterRef & { order: number };
  const candidates: Candidate[] = [];
  const seen = new Set<string>();

  const consider = (link: { href: string; text: string }, order: number, requirePrefix: boolean) => {
    let target: URL;
    try {
      target = new URL(link.href);
    } catch {
      return;
    }
    if (target.hostname !== pageUrl.hostname) return;
    if (requirePrefix && !target.pathname.startsWith(novelPrefix)) return;
    if (target.pathname === novelPrefix) return;
    if (/\/(?:page|author|tag|genre|comment|share|login|register)\b/i.test(target.pathname)) return;

    target.hash = "";
    target.search = "";
    const key = target.pathname.replace(/\/+$/, "");
    const segments = target.pathname.split("/").filter(Boolean);
    const last = segments[segments.length - 1] ?? "";
    const looksLikeChapter =
      CHAPTER_PATH_RE.test(last) || /chapter/i.test(link.text) || /chapter/i.test(last);
    if (!looksLikeChapter) return;
    if (seen.has(key)) return;
    seen.add(key);

    const number = parseChapterNumber(link.text) ?? parseChapterNumber(last);
    candidates.push({
      externalId: key,
      url: target.toString(),
      title: link.text || `Chapter ${number ?? candidates.length + 1}`,
      number,
      order,
    });
  };

  links.forEach((link, order) => consider(link, order, true));
  if (candidates.length === 0) {
    // Some sites link chapters from a global path that is not nested under the
    // novel slug; fall back to any chapter-looking link on the same host.
    links.forEach((link, order) => consider(link, order, false));
  }

  candidates.sort(
    (a, b) => (a.number ?? Number.MAX_SAFE_INTEGER) - (b.number ?? Number.MAX_SAFE_INTEGER) || a.order - b.order,
  );

  return candidates.map((candidate) => ({
    externalId: candidate.externalId,
    url: candidate.url,
    title: candidate.title,
    number: candidate.number,
  }));
}

const CONTENT_ID_RE = /^(?:chapter[-_]?content|chapter[-_]?body|chapter[-_]?text|content|entry[-_]?content|text[-_]?content)$/i;
const CONTENT_CLASS_RE =
  /chapter[-_]?content|entry[-_]?content|post[-_]?content|reading[-_]?content|chapter[-_]?text|text[-_]?content|text-left|read-content/i;

function extractChapterBody(html: string): string | null {
  const byId = extractFirstElement(html, (tag) => CONTENT_ID_RE.test((tag.attrs.id ?? "").trim()));
  if (byId) return byId.inner;

  const byClass = extractFirstElement(html, (tag) => CONTENT_CLASS_RE.test(attrText(tag)));
  if (byClass) return byClass.inner;

  const article = extractFirstElement(html, (tag) => tag.name === "article");
  if (article) return article.inner;

  const main = extractFirstElement(html, (tag) => tag.name === "main");
  if (main) return main.inner;

  const body = extractFirstElement(html, (tag) => tag.name === "body");
  return body ? body.inner : null;
}

const BOILERPLATE_RE =
  /(?:\b(?:read|visit|support|join|check)\b[^.\n]{0,80}\b(?:mtl(?:novel)?|novel|discord|patreon|ko-?fi|translator)\b)|(?:\btranslated\s+(?:by|at)\b)|(?:\bmtlnovel\.com\b)|(?:\bfanmtl\.com\b)|(?:\bplease\s+do\s+not\s+(?:repost|copy)\b)/i;

/** True for watermark/credit lines that MTL sites inject into chapters. */
export function isBoilerplateLine(line: string): boolean {
  const text = line.trim();
  return text.length > 0 && text.length <= 300 && BOILERPLATE_RE.test(text);
}


export function createMtlAdapter(options: MtlAdapterOptions = {}): SourceAdapter {
  const base = normalizeHttpBaseUrl(options.baseUrl ?? process.env.MTL_BASE_URL ?? DEFAULT_BASE_URL);
  const allowedHosts = hostAllowlist(base, [
    ...parseHostList(process.env.MTL_EXTRA_HOSTS),
    ...(options.extraHosts ?? []),
  ]);

  const supports = (url: URL): boolean =>
    (url.protocol === "http:" || url.protocol === "https:") && allowedHosts.has(url.hostname.toLowerCase());

  const canonicalNovelUrl = (url: URL): URL => {
    const info = analyzeUrl(url);
    if (!info) {
      throw new SourceError("That URL does not point at a fanfic page.", 400, "INVALID_SOURCE_URL");
    }
    return info.novelUrl;
  };

  const externalIdFromUrl = (url: URL): string => {
    const info = analyzeUrl(url);
    if (!info) {
      throw new SourceError("That URL does not point at a fanfic page.", 400, "INVALID_SOURCE_URL");
    }
    return info.externalId;
  };

  return {
    key: "mtl",
    name: "MTL (machine-translated novels)",
    baseUrl: base.origin,
    attribution: `Machine-translated content originally published at ${base.hostname}`,
    rateLimitPerMinute: 20,

    supports,
    canonicalNovelUrl,
    externalIdFromUrl,

    async fetchNovel(url, ctx): Promise<SourceNovelBundle> {
      assertAllowedUrl(url, allowedHosts);
      const info = analyzeUrl(url);
      if (!info) {
        throw new SourceError("That URL does not point at a fanfic page.", 400, "INVALID_SOURCE_URL");
      }

      const { html, finalUrl } = await fetchHtmlPage(info.novelUrl, ctx, { allowedHosts });
      const metadata = parseNovelMetadata(html, finalUrl, info);
      const chapters = parseChapterList(html, finalUrl, info);
      return { metadata, chapters };
    },

    async fetchChapter(ref, ctx): Promise<SourceChapterContent> {
      const url = new URL(ref.url);
      assertAllowedUrl(url, allowedHosts);

      const { html } = await fetchHtmlPage(url, ctx, { allowedHosts });

      const title = cleanTitle(
        firstNonEmpty(
          textOfFirstElement(html, (tag) => tag.name === "h1"),
          textOfFirstElement(html, (tag) => /chapter[-_]?title/i.test(attrText(tag))),
          getMetaContent(html, ["og:title"]),
          ref.title,
        ) ?? ref.title,
      );

      const body = extractChapterBody(html);
      if (!body) {
        throw new SourceError("Could not find chapter text on the page.", 502, "SOURCE_PARSE_FAILED");
      }

      const content = cleanChapterMarkup(body, { isBoilerplate: isBoilerplateLine });
      if (stripTags(content).length === 0) {
        throw new SourceError("The chapter page had no readable text.", 502, "SOURCE_PARSE_FAILED");
      }

      return {
        externalId: ref.externalId,
        url: ref.url,
        title: title.slice(0, 200),
        content,
      };
    },
  };
}
