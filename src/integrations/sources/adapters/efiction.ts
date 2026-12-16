/**
 * eFiction adapter (the PHP fanfic-archive software used by dozens of sites).
 *
 * Canonical URLs (FanFicFare-verified structure):
 *   https://host/<path>/viewstory.php?sid=<id>
 *   https://host/<path>/viewstory.php?sid=<id>&chapter=<n>
 *
 * Where things live on an eFiction page:
 *  - `div#pagetitle`: first link = title, second = author (`viewuser.php`).
 *  - `div.infobox div.content span.label`: label/value metadata pairs
 *    (Summary, Genres, Category, Rating, Completed, Language, Characters, ...).
 *  - `&index=1`: table of contents with `<b>1.</b> <a href="#1">Title</a>`
 *    (or `chapter=<n>` links).
 *  - `&action=printable`: clean chapter text in `div.chapter`.
 *  - Warning/age gates: `div.errortext` with an `ageconsent`/`warning` link;
 *    the adapter acknowledges it (ageconsent=ok) once, like a reader would.
 *
 * Hosts are not one domain: configure each archive with `EFICTION_HOSTS`
 * (comma separated). Everything is allowlisted, redirects included.
 */

import {
  attrText,
  collapseWhitespace,
  extractFirstElement,
  extractLinks,
  getDocumentTitle,
  stripTags,
  type TagToken,
} from "../html";
import { cleanChapterMarkup } from "../clean";
import { languageCode } from "../languages";
import { assertAllowedUrl, fetchHtmlPage, hostAllowlist, parseHostList } from "../fetch";
import {
  SourceError,
  type FetchContext,
  type SourceAdapter,
  type SourceChapterContent,
  type SourceChapterRef,
  type SourceNovelBundle,
  type SourceNovelMetadata,
} from "../types";

const STORY_SCRIPT = "viewstory.php";
const PLACEHOLDER_BASE_URL = "https://efiction.invalid";

export type EfictionAdapterOptions = {
  hosts?: string[];
  extraHosts?: string[];
};

type UrlInfo = {
  storyId: string;
  chapterId: number | null;
  /** Path prefix the archive is installed under (usually "/"). */
  prefix: string;
};

function analyzeUrl(url: URL): UrlInfo | null {
  const match = /^(.*\/)?viewstory\.php$/i.exec(url.pathname);
  if (!match) return null;

  const storyId = url.searchParams.get("sid");
  if (!storyId || !/^\d+$/.test(storyId)) return null;

  const chapterRaw = url.searchParams.get("chapter");
  const chapterId = chapterRaw && /^\d+$/.test(chapterRaw) ? Number.parseInt(chapterRaw, 10) : null;

  return { storyId, chapterId, prefix: match[1] ?? "/" };
}

/** `www.` never changes identity, so it is dropped from ids. */
function sourceHost(host: string): string {
  return host.toLowerCase().replace(/^www\./, "");
}

/** Host-qualified id: separate archives reuse the same numeric story ids. */
export function efictionExternalId(host: string, storyId: string): string {
  return `${sourceHost(host)}:${storyId}`;
}

/** Canonical story URL (keeps the archive's install prefix). */
function storyUrlFor(url: URL, info: UrlInfo): URL {
  const canonical = new URL(url.origin);
  canonical.pathname = `${info.prefix}${STORY_SCRIPT}`.replace(/\/{2,}/g, "/");
  canonical.searchParams.set("sid", info.storyId);
  return canonical;
}

function withParams(url: URL, params: Record<string, string>): URL {
  const next = new URL(url.toString());
  for (const [key, value] of Object.entries(params)) next.searchParams.set(key, value);
  return next;
}

function splitList(value: string): string[] {
  return value
    .split(/[,;]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

function textOfElement(html: string, match: (tag: TagToken) => boolean): string | null {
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

/** Text of an eFiction error div, if the page is an error page. */
function findErrorMessage(html: string): string | null {
  const error = extractFirstElement(
    html,
    (tag) => tag.name === "div" && /errortext|errormsg/i.test(tag.attrs.class ?? ""),
  );
  if (!error) return null;
  return collapseWhitespace(stripTags(error.inner)).slice(0, 300) || "Unknown source error.";
}

/**
 * Fetch an eFiction page, acknowledging an age/warning gate once. Login-only
 * and unvalidated-story errors surface as clear `SourceError`s.
 */
async function fetchStoryPage(
  url: URL,
  ctx: FetchContext,
  allowedHosts: ReadonlySet<string>,
): Promise<{ html: string; finalUrl: URL }> {
  const first = await fetchHtmlPage(url, ctx, { allowedHosts });
  const error = findErrorMessage(first.html);
  if (!error) return first;

  const warningLink = extractLinks(first.html, first.finalUrl).find((link) => {
    try {
      return /(?:ageconsent|warning)=/i.test(link.href) && /viewstory\.php/i.test(new URL(link.href).pathname);
    } catch {
      return false;
    }
  });

  if (!warningLink) {
    throw new SourceError(`Source refused access: ${error}`, 403, "SOURCE_ACCESS_DENIED");
  }

  const target = withParams(new URL(warningLink.href), { ageconsent: "ok" });
  const second = await fetchHtmlPage(target, ctx, { allowedHosts });
  const secondError = findErrorMessage(second.html);
  if (secondError) {
    throw new SourceError(`Source refused access: ${secondError}`, 403, "SOURCE_ACCESS_DENIED");
  }
  return second;
}

/** Parse `div.infobox div.content span.label` label/value pairs. */
function parseInfoBox(html: string): Map<string, string> {
  const box = extractFirstElement(
    html,
    (tag) => tag.name === "div" && /\binfobox\b/.test(tag.attrs.class ?? ""),
  );
  if (!box) return new Map();

  const content =
    extractFirstElement(box.inner, (tag) => tag.name === "div" && /\bcontent\b/.test(tag.attrs.class ?? ""))
      ?.inner ?? box.inner;

  const labels = [...content.matchAll(/<span class="label">([\s\S]*?)<\/span>/gi)];
  const result = new Map<string, string>();

  labels.forEach((label, index) => {
    const key = stripTags(label[1]).replace(/\s*:\s*$/, "").trim().toLowerCase();
    const start = (label.index ?? 0) + label[0].length;
    const end = index + 1 < labels.length ? labels[index + 1].index ?? content.length : content.length;
    const value = collapseWhitespace(stripTags(content.slice(start, end)));
    if (key && value) result.set(key, value);
  });

  return result;
}

function parseMetadata(html: string, pageUrl: URL, info: UrlInfo): SourceNovelMetadata {
  const titleBlock = extractFirstElement(html, (tag) => tag.attrs.id === "pagetitle");
  const titleLinks = titleBlock ? extractLinks(titleBlock.inner, pageUrl) : [];
  const allLinks = extractLinks(html, pageUrl);

  const title =
    firstNonEmpty(
      titleLinks[0]?.text,
      textOfElement(html, (tag) => tag.name === "h1"),
      getDocumentTitle(html),
    ) ?? "Untitled fanfic";

  const author =
    firstNonEmpty(
      titleLinks[1]?.text,
      allLinks.find((link) => /viewuser\.php/i.test(new URL(link.href).pathname))?.text,
    ) ?? null;

  const box = parseInfoBox(html);
  const summary =
    firstNonEmpty(
      box.get("summary"),
      box.get("description"),
      textOfElement(html, (tag) => /summary|description/i.test(attrText(tag))),
    ) ?? "";

  const genres: string[] = [];
  const tags: string[] = [];
  for (const [key, value] of box) {
    if (/genre|category/.test(key)) {
      genres.push(...splitList(value));
    } else if (/warning|character|pairing|relationship|challenge|tag/.test(key)) {
      tags.push(...splitList(value));
    }
  }
  const rating = box.get("rating") ?? box.get("rated");
  if (rating) tags.push(rating);

  const completed = box.get("completed") ?? box.get("status");
  const status = completed
    ? /yes|complete|ja|igen/i.test(completed)
      ? "Completed"
      : "In Progress"
    : null;

  return {
    externalId: efictionExternalId(pageUrl.hostname, info.storyId),
    url: storyUrlFor(pageUrl, info).toString(),
    title: collapseWhitespace(title),
    altTitle: box.get("alternate title") ?? null,
    author: author ? collapseWhitespace(author) : null,
    synopsis: summary,
    coverUrl: null,
    status,
    language: languageCode(box.get("language")),
    tags,
    genres,
    attribution: `${author ?? "Unknown author"} · eFiction (${pageUrl.hostname})`,
  };
}

/**
 * Chapter list from a TOC page: explicit `chapter=<n>` links plus the
 * classic `<b>1.</b> <a href="#1">Title</a>` anchors.
 */
function parseChapterList(html: string, storyUrl: URL, storyId: string): SourceChapterRef[] {
  const chapters = new Map<number, { title: string; url: string }>();

  const ensure = (number: number) => {
    if (!Number.isFinite(number) || number <= 0) return null;
    let entry = chapters.get(number);
    if (!entry) {
      entry = { title: "", url: withParams(storyUrl, { chapter: String(number) }).toString() };
      chapters.set(number, entry);
    }
    return entry;
  };

  for (const link of extractLinks(html, storyUrl)) {
    let target: URL;
    try {
      target = new URL(link.href);
    } catch {
      continue;
    }
    if (!new RegExp(`${STORY_SCRIPT}$`, "i").test(target.pathname)) continue;
    if (target.searchParams.get("sid") !== storyId) continue;
    const raw = target.searchParams.get("chapter");
    if (!raw || !/^\d+$/.test(raw)) continue;
    const entry = ensure(Number.parseInt(raw, 10));
    if (entry && !entry.title) entry.title = link.text;
  }

  const anchorRe = /<b>\s*(\d+)\.?\s*<\/b>\s*<a[^>]*href="#(\d+)"[^>]*>([\s\S]*?)<\/a>/gi;
  for (const match of html.matchAll(anchorRe)) {
    const entry = ensure(Number.parseInt(match[2], 10));
    if (entry && !entry.title) entry.title = collapseWhitespace(stripTags(match[3]));
  }

  return [...chapters.entries()]
    .sort(([a], [b]) => a - b)
    .map(([number, entry]) => ({
      externalId: `${storyId}:${number}`,
      url: entry.url,
      title: entry.title || `Chapter ${number}`,
      number,
    }));
}

export function createEfictionAdapter(options: EfictionAdapterOptions = {}): SourceAdapter {
  const hosts = [
    ...(options.hosts ?? parseHostList(process.env.EFICTION_HOSTS)),
    ...(options.extraHosts ?? []),
  ];
  const primary = hosts[0] ? new URL(`https://${hosts[0]}`) : null;
  const allowedHosts = primary ? hostAllowlist(primary, hosts) : new Set<string>();

  const supports = (url: URL): boolean =>
    (url.protocol === "http:" || url.protocol === "https:") &&
    allowedHosts.has(url.hostname.toLowerCase()) &&
    analyzeUrl(url) !== null;

  const requireInfo = (url: URL): UrlInfo => {
    const info = analyzeUrl(url);
    if (!info) {
      throw new SourceError("That URL does not point at an eFiction story.", 400, "INVALID_SOURCE_URL");
    }
    return info;
  };

  return {
    key: "efiction",
    name: "eFiction archives",
    baseUrl: primary?.origin ?? PLACEHOLDER_BASE_URL,
    attribution: "Fanfic from an eFiction archive",
    rateLimitPerMinute: 30,

    supports,
    canonicalNovelUrl: (url) => storyUrlFor(url, requireInfo(url)),
    externalIdFromUrl: (url) => efictionExternalId(url.hostname, requireInfo(url).storyId),

    async fetchNovel(url, ctx): Promise<SourceNovelBundle> {
      assertAllowedUrl(url, allowedHosts);
      const info = requireInfo(url);
      const storyUrl = storyUrlFor(url, info);

      const { html, finalUrl } = await fetchStoryPage(storyUrl, ctx, allowedHosts);
      const metadata = parseMetadata(html, finalUrl, info);

      // The TOC page lists every chapter; tolerate failures (single-chapter
      // stories may not have one) and fall back to links on the story page.
      let chapters: SourceChapterRef[] = [];
      try {
        const toc = await fetchStoryPage(withParams(storyUrl, { index: "1" }), ctx, allowedHosts);
        chapters = parseChapterList(toc.html, storyUrl, info.storyId);
      } catch {
        chapters = [];
      }
      if (chapters.length === 0) chapters = parseChapterList(html, storyUrl, info.storyId);
      if (chapters.length === 0) {
        chapters = [
          {
            externalId: `${info.storyId}:1`,
            url: storyUrl.toString(),
            title: "Chapter 1",
            number: 1,
          },
        ];
      }

      return { metadata, chapters };
    },

    async fetchChapter(ref, ctx): Promise<SourceChapterContent> {
      const url = new URL(ref.url);
      assertAllowedUrl(url, allowedHosts);

      const printable = withParams(url, { action: "printable", textsize: "0" });
      const { html } = await fetchStoryPage(printable, ctx, allowedHosts);

      const body =
        extractFirstElement(html, (tag) => tag.name === "div" && /\bchapter\b/.test(tag.attrs.class ?? ""))
          ?.inner ??
        extractFirstElement(html, (tag) => /storytext|chaptertext/i.test(attrText(tag)))?.inner ??
        extractFirstElement(html, (tag) => tag.name === "body")?.inner;

      if (!body) {
        throw new SourceError("Could not find chapter text on the eFiction page.", 502, "SOURCE_PARSE_FAILED");
      }

      // Drop a leading "Chapter N" heading; the chapter title is stored separately.
      const withoutHeading = body.replace(/^\s*<h[1-3][^>]*>[\s\S]*?<\/h[1-3]>/i, (heading) =>
        /chapter/i.test(stripTags(heading)) ? "" : heading,
      );

      const content = cleanChapterMarkup(withoutHeading);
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
