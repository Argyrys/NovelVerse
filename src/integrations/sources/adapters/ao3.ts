/**
 * AO3 adapter (Archive of Our Own and OTW-software archives).
 *
 * The same markup powers the whole OTW family, so this adapter also works
 * for squidgeworld.org, adastrafanfic.com, superlove.sayitditto.net and
 * cfaarchive.org (add their hosts through `AO3_EXTRA_HOSTS`).
 *
 * URLs:
 *   https://archiveofourown.org/works/<id>
 *   https://archiveofourown.org/works/<id>/chapters/<chapterId>
 *
 * Notes:
 *  - Adult works are gated behind an acknowledgement page; the adapter sends
 *    the `view_adult=true` cookie and, if the gate is still shown, follows the
 *    page's own "Yes, Continue" link.
 *  - AO3 is donor-funded and rate limits aggressively: the adapter keeps a
 *    low per-minute budget and the import service spaces chapter fetches.
 *  - Only work pages are fetched (AO3 disallows `/downloads/` for crawlers);
 *    chapter text is stored only when the rights gate allows it.
 */

import {
  collapseWhitespace,
  extractAllElements,
  extractFirstElement,
  extractLinks,
  findFirstTag,
  getDocumentTitle,
  parseAttributes,
  removeElements,
  stripTags,
  type TagToken,
} from "../html";
import { cleanChapterMarkup } from "../clean";
import { languageCode } from "../languages";
import {
  assertAllowedUrl,
  fetchHtmlPage,
  hostAllowlist,
  normalizeHttpBaseUrl,
  parseHostList,
} from "../fetch";
import {
  SourceError,
  type FetchContext,
  type SourceAdapter,
  type SourceChapterContent,
  type SourceChapterRef,
  type SourceNovelBundle,
  type SourceNovelMetadata,
} from "../types";

const DEFAULT_BASE_URL = "https://archiveofourown.org";
/** Work pages can embed a whole long work, so allow more than the default. */
const MAX_PAGE_BYTES = 20_000_000;
const WORK_PATH_RE = /^\/works\/(\d+)(?:\/chapters\/(\d+))?/;

export type Ao3AdapterOptions = {
  baseUrl?: string;
  extraHosts?: string[];
};

type UrlInfo = { workId: string; chapterId: string | null };

function analyzeUrl(url: URL): UrlInfo | null {
  const match = WORK_PATH_RE.exec(url.pathname);
  if (!match) return null;
  return { workId: match[1], chapterId: match[2] ?? null };
}

/**
 * Host-qualified external id: OTW-software archives have independent work
 * ids (SquidgeWorld work 111 is not AO3 work 111), so the host is part of
 * the identity. `www.` is ignored so both spellings agree.
 */
function externalIdFor(host: string, workId: string): string {
  return `${host.toLowerCase().replace(/^www\./, "")}:${workId}`;
}

function firstNonEmpty(...values: Array<string | null | undefined>): string | null {
  for (const value of values) {
    const trimmed = value?.trim();
    if (trimmed) return trimmed;
  }
  return null;
}

function textOfElement(html: string, match: (tag: TagToken) => boolean): string | null {
  const found = extractFirstElement(html, match);
  if (!found) return null;
  const text = collapseWhitespace(stripTags(found.inner));
  return text.length > 0 ? text : null;
}

/** Strip the site suffix AO3 appends to document titles. */
export function cleanWorkTitle(raw: string): string {
  const title = collapseWhitespace(raw).replace(/\s*\|\s*Archive of Our Own\s*$/i, "").trim();
  return title.length > 0 ? title : "Untitled work";
}

/** Document titles look like "Title - Chapter 1 - Author - Fandom | AO3". */
function titleFromDocument(raw: string | null): string | null {
  if (!raw) return null;
  const withoutSite = raw.replace(/\s*\|\s*[^|]*$/, "").trim();
  const first = withoutSite.split(/\s+-\s+/)[0]?.trim();
  return first || withoutSite || null;
}

function parseChapterNumber(raw: string): number | null {
  const match = /^\s*(\d+)\s*[.:)\-]/.exec(raw) ?? /(\d+)/.exec(raw);
  if (!match) return null;
  const value = Number.parseInt(match[1], 10);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function parseMetadata(html: string, pageUrl: URL, info: UrlInfo): SourceNovelMetadata {
  const links = extractLinks(html, pageUrl);

  const title = cleanWorkTitle(
    firstNonEmpty(
      textOfElement(html, (tag) => tag.name === "h2" && /\btitle\b/.test(tag.attrs.class ?? "")),
      links.find((link) => new URL(link.href).pathname === `/works/${info.workId}`)?.text,
      titleFromDocument(getDocumentTitle(html)),
    ) ?? "Untitled work",
  );

  const byline = extractFirstElement(html, (tag) => tag.name === "h3" && /byline/.test(tag.attrs.class ?? ""));
  const author = byline
    ? collapseWhitespace(stripTags(byline.inner).replace(/^by\s+/i, "")) || null
    : (links.find((link) => link.attrs.rel === "author")?.text ?? null);

  const summaryBlock = extractFirstElement(html, (tag) =>
    /(?:^|\s)summary(?:\s|$)/.test(tag.attrs.class ?? ""),
  );
  const synopsis = summaryBlock
    ? stripTags(summaryBlock.inner).replace(/^summary[:\s]*/i, "").trim()
    : "";

  const tagList = extractFirstElement(
    html,
    (tag) =>
      (tag.name === "dl" || tag.name === "ul") && /(?:^|\s)tags(?:\s|$)/.test(tag.attrs.class ?? ""),
  );
  const tags: string[] = [];
  const seenTags = new Set<string>();
  if (tagList) {
    for (const link of extractLinks(tagList.outer, pageUrl)) {
      const isTag = /\/tags\//.test(new URL(link.href).pathname) || /\btag\b/.test(link.attrs.class ?? "");
      if (!isTag || !link.text) continue;
      const key = link.text.toLowerCase();
      if (seenTags.has(key)) continue;
      seenTags.add(key);
      tags.push(link.text);
    }
  }

  const languageName = textOfElement(
    html,
    (tag) => tag.name === "dd" && /\blanguage\b/.test(tag.attrs.class ?? ""),
  );

  const chaptersText = textOfElement(
    html,
    (tag) => tag.name === "dd" && /\bchapters\b/.test(tag.attrs.class ?? ""),
  );
  const ratio = /(\d+)\s*\/\s*(\d+|\?)/.exec(chaptersText ?? "");
  let status: string | null = null;
  if (ratio) {
    status = ratio[2] !== "?" && ratio[1] === ratio[2] ? "Completed" : "Work in Progress";
  }
  if (!status) {
    const statusLabel = textOfElement(
      html,
      (tag) => tag.name === "dt" && /\bstatus\b/.test(tag.attrs.class ?? ""),
    );
    if (statusLabel) status = /completed/i.test(statusLabel) ? "Completed" : "Work in Progress";
  }
  if (!status && findFirstTag(html, (tag) => /complete-yes/.test(tag.attrs.class ?? ""))) {
    status = "Completed";
  } else if (!status && findFirstTag(html, (tag) => /complete-no|iswip/.test(tag.attrs.class ?? ""))) {
    status = "Work in Progress";
  }

  return {
    externalId: externalIdFor(pageUrl.hostname, info.workId),
    url: `${pageUrl.origin}/works/${info.workId}`,
    title,
    altTitle: null,
    author,
    synopsis,
    coverUrl: null,
    status,
    language: languageCode(languageName),
    tags,
    genres: [],
    attribution: `${author ?? "Anonymous"} · AO3 (${pageUrl.hostname})`,
  };
}

function parseChapterList(html: string, pageUrl: URL, info: UrlInfo): SourceChapterRef[] {
  const refs: SourceChapterRef[] = [];
  const seen = new Set<string>();
  const chapterPathRe = new RegExp(`^/works/${info.workId}/chapters/\\d+`);

  const push = (href: string, label: string) => {
    let target: URL;
    try {
      target = new URL(href, pageUrl);
    } catch {
      return;
    }
    target.search = "";
    target.hash = "";
    if (!chapterPathRe.test(target.pathname)) return;
    if (seen.has(target.pathname)) return;
    seen.add(target.pathname);

    const title = collapseWhitespace(label);
    const number = parseChapterNumber(title) ?? refs.length + 1;
    refs.push({
      externalId: target.pathname,
      url: target.toString(),
      title: title || `Chapter ${number}`,
      number,
    });
  };

  const select = extractFirstElement(html, (tag) => tag.attrs.id === "selected_id");
  if (select) {
    for (const match of select.inner.matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/gi)) {
      const attrs = parseAttributes(match[1]);
      if (attrs.value) push(attrs.value, stripTags(match[2]));
    }
  }

  if (refs.length === 0) {
    for (const link of extractLinks(html, pageUrl)) {
      if (chapterPathRe.test(new URL(link.href).pathname)) push(link.href, link.text);
    }
  }

  if (refs.length === 0) {
    refs.push({
      externalId: `/works/${info.workId}`,
      url: `${pageUrl.origin}/works/${info.workId}`,
      title: "Chapter 1",
      number: 1,
    });
  }

  return refs;
}

function extractChapterBody(scope: string): string | null {
  const content = extractFirstElement(
    scope,
    (tag) =>
      tag.name === "div" &&
      /\buserstuff\b/.test(tag.attrs.class ?? "") &&
      !/\b(?:summary|notes?|preface)\b/.test(tag.attrs.class ?? ""),
  );
  if (content) return content.inner;

  const article = extractFirstElement(scope, (tag) => tag.attrs.role === "article");
  return article ? article.inner : null;
}

function isAdultGate(html: string): boolean {
  return /Adult Content Warning/i.test(html) && !/id="workskin"/.test(html);
}

export function createAo3Adapter(options: Ao3AdapterOptions = {}): SourceAdapter {
  const base = normalizeHttpBaseUrl(options.baseUrl ?? process.env.AO3_BASE_URL ?? DEFAULT_BASE_URL);
  const allowedHosts = hostAllowlist(base, [
    ...parseHostList(process.env.AO3_EXTRA_HOSTS),
    ...(options.extraHosts ?? []),
  ]);

  /**
   * Fetch an AO3 page, acknowledging the adult-content gate the same way a
   * browser does: send the cookie, and follow the page's continue link when
   * the gate is still shown.
   */
  async function fetchPage(
    url: URL,
    ctx: FetchContext,
  ): Promise<{ html: string; finalUrl: URL }> {
    const headers = { cookie: "view_adult=true" };
    const request = (target: URL) =>
      fetchHtmlPage(target, ctx, { allowedHosts, headers, maxBytes: MAX_PAGE_BYTES });

    const first = await request(url);
    if (!isAdultGate(first.html)) return first;

    const continueHref = extractLinks(first.html, first.finalUrl).find((link) =>
      /view_adult=true/.test(link.href),
    )?.href;
    if (!continueHref) {
      throw new SourceError(
        "AO3 requires adult-content acknowledgement before this work can be read.",
        403,
        "SOURCE_ADULT_GATE",
      );
    }

    const second = await request(new URL(continueHref));
    if (isAdultGate(second.html)) {
      throw new SourceError(
        "AO3 still requires adult-content acknowledgement after continuing.",
        403,
        "SOURCE_ADULT_GATE",
      );
    }
    return second;
  }

  const supports = (url: URL): boolean =>
    (url.protocol === "http:" || url.protocol === "https:") &&
    allowedHosts.has(url.hostname.toLowerCase()) &&
    WORK_PATH_RE.test(url.pathname);

  const canonicalNovelUrl = (url: URL): URL => {
    const info = analyzeUrl(url);
    if (!info) {
      throw new SourceError("That URL does not point at an AO3 work.", 400, "INVALID_SOURCE_URL");
    }
    return new URL(`/works/${info.workId}`, url.origin);
  };

  const externalIdFromUrl = (url: URL): string => {
    const info = analyzeUrl(url);
    if (!info) {
      throw new SourceError("That URL does not point at an AO3 work.", 400, "INVALID_SOURCE_URL");
    }
    return externalIdFor(url.hostname, info.workId);
  };

  return {
    key: "ao3",
    name: "AO3 (Archive of Our Own)",
    baseUrl: base.origin,
    attribution: `Fanfic from ${base.hostname}`,
    // AO3 is donor-funded and rate limits hard; stay well under it.
    rateLimitPerMinute: 12,

    supports,
    canonicalNovelUrl,
    externalIdFromUrl,

    async fetchNovel(url, ctx): Promise<SourceNovelBundle> {
      assertAllowedUrl(url, allowedHosts);
      const info = analyzeUrl(url);
      if (!info) {
        throw new SourceError("That URL does not point at an AO3 work.", 400, "INVALID_SOURCE_URL");
      }

      const { html, finalUrl } = await fetchPage(canonicalNovelUrl(url), ctx);
      return {
        metadata: parseMetadata(html, finalUrl, info),
        chapters: parseChapterList(html, finalUrl, info),
      };
    },

    async fetchChapter(ref, ctx): Promise<SourceChapterContent> {
      const url = new URL(ref.url);
      assertAllowedUrl(url, allowedHosts);

      const { html } = await fetchPage(url, ctx);

      const chaptersScope = extractFirstElement(html, (tag) => tag.attrs.id === "chapters")?.inner ?? html;
      const title = cleanWorkTitle(
        firstNonEmpty(
          textOfElement(chaptersScope, (tag) => tag.name === "h3" && /\btitle\b/.test(tag.attrs.class ?? "")),
          ref.title,
        ) ?? ref.title,
      );

      const body = extractChapterBody(chaptersScope);
      if (!body) {
        throw new SourceError("Could not find chapter text on the AO3 page.", 502, "SOURCE_PARSE_FAILED");
      }

      // AO3 wraps the text in landmark headings like "Chapter Text".
      const withoutLandmarks = removeElements(
        body,
        (tag) => /\blandmark\b/.test(tag.attrs.class ?? "") && /\bheading\b/.test(tag.attrs.class ?? ""),
      );
      const content = cleanChapterMarkup(withoutLandmarks);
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

// ---------------------------------------------------------------------------
// Work listing (catalog sync)
// ---------------------------------------------------------------------------

/**
 * AO3 tag URLs encode punctuation as `*x*` (M/M → M*s*M, A&B → A*a*B).
 * Everything else is percent-encoded.
 */
const AO3_TAG_ESCAPES: Record<string, string> = {
  "/": "*s*",
  "&": "*a*",
  ".": "*d*",
  "?": "*q*",
};

export function ao3TagPath(tag: string): string {
  return tag
    .trim()
    .split("")
    .map((char) => AO3_TAG_ESCAPES[char] ?? encodeURIComponent(char))
    .join("");
}

/**
 * Parse a tag/listing page (`/tags/<tag>/works?page=N`) into work metadata.
 * AO3 renders each work as `li.work.blurb` with the same fields as a work
 * header, so catalog entries can be created without visiting each work.
 */
export function parseAo3WorkListing(html: string, pageUrl: URL): SourceNovelMetadata[] {
  const results: SourceNovelMetadata[] = [];
  const blurbs = extractAllElements(
    html,
    (tag) =>
      tag.name === "li" &&
      /\bblurb\b/.test(tag.attrs.class ?? "") &&
      /\bwork\b/.test(tag.attrs.class ?? ""),
    100,
  );

  for (const blurb of blurbs) {
    const parsed = parseBlurb(blurb.inner, pageUrl);
    if (parsed) results.push(parsed);
  }
  return results;
}

function parseBlurb(html: string, pageUrl: URL): SourceNovelMetadata | null {
  const links = extractLinks(html, pageUrl);
  const workLink = links.find((link) => /^\/works\/\d+\/?$/.test(new URL(link.href).pathname));
  const workId = workLink ? /\/works\/(\d+)/.exec(new URL(workLink.href).pathname)?.[1] : undefined;
  if (!workLink || !workId) return null;

  const author = links.find((link) => link.attrs.rel === "author")?.text ?? null;

  const tags: string[] = [];
  const seen = new Set<string>();
  const addTag = (value: string) => {
    const text = collapseWhitespace(value);
    const key = text.toLowerCase();
    if (!text || seen.has(key)) return;
    seen.add(key);
    tags.push(text);
  };
  for (const link of links) {
    if (/^\/tags\//.test(new URL(link.href).pathname)) addTag(link.text);
  }
  // Rating / warning / category / completion chips ("Explicit", "M/M", ...).
  for (const match of html.matchAll(/<span class="text">([\s\S]*?)<\/span>/g)) {
    addTag(stripTags(match[1]));
  }

  const summary = extractFirstElement(
    html,
    (tag) => tag.name === "blockquote" && /\bsummary\b/.test(tag.attrs.class ?? ""),
  );
  const languageName = textOfElement(
    html,
    (tag) => tag.name === "dd" && /\blanguage\b/.test(tag.attrs.class ?? ""),
  );

  const status = /class="[^"]*complete-yes/.test(html)
    ? "Completed"
    : /class="[^"]*complete-no/.test(html) || /class="[^"]*iswip/.test(html)
      ? "Work in Progress"
      : null;

  return {
    externalId: externalIdFor(pageUrl.hostname, workId),
    url: new URL(`/works/${workId}`, pageUrl).toString(),
    title: cleanWorkTitle(workLink.text),
    altTitle: null,
    author,
    synopsis: summary ? stripTags(summary.inner) : "",
    coverUrl: null,
    status,
    language: languageCode(languageName),
    tags,
    genres: [],
    attribution: `${author ?? "Anonymous"} · AO3 (${pageUrl.hostname})`,
  };
}
