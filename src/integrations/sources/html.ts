/**
 * Dependency-free HTML helpers for source adapters.
 *
 * The adapters only need a handful of primitives: decode entities, read
 * meta tags, pull one element out by id/class, follow links and strip
 * boilerplate. A full DOM parser would be overkill (and another runtime
 * dependency), so this module implements a small, well-tested tag scanner.
 * It is intentionally forgiving rather than standards-compliant: source
 * pages are messy, and adapters always treat the result as untrusted.
 */

export type TagToken = {
  name: string;
  closing: boolean;
  selfClosing: boolean;
  attrs: Record<string, string>;
  /** Offset of the `<` of the tag. */
  start: number;
  /** Offset just past the `>` of the tag. */
  end: number;
};

const VOID_TAGS = new Set([
  "area", "base", "br", "col", "embed", "hr", "img", "input",
  "link", "meta", "param", "source", "track", "wbr",
]);

/** Elements whose content is raw text and must not be scanned as markup. */
const RAW_TEXT_TAGS = new Set(["script", "style", "textarea", "title"]);

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  mdash: "—",
  ndash: "–",
  hellip: "…",
  lsquo: "‘",
  rsquo: "’",
  ldquo: "“",
  rdquo: "”",
  copy: "©",
  reg: "®",
  trade: "™",
};

/** Decode the common named entities plus numeric (`&#123;` / `&#x7B;`) ones. */
export function decodeHtmlEntities(input: string): string {
  if (!input.includes("&")) return input;
  return input.replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]*);/gi, (match, body: string) => {
    if (body.startsWith("#")) {
      const hex = body[1]?.toLowerCase() === "x";
      const code = hex ? Number.parseInt(body.slice(2), 16) : Number.parseInt(body.slice(1), 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match;
      try {
        return String.fromCodePoint(code);
      } catch {
        return match;
      }
    }
    return NAMED_ENTITIES[body.toLowerCase()] ?? match;
  });
}

const ATTR_RE = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>`=]+))/g;

/** Parse the attribute section of an opening tag. */
export function parseAttributes(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of raw.matchAll(ATTR_RE)) {
    attrs[match[1].toLowerCase()] = decodeHtmlEntities(match[2] ?? match[3] ?? match[4] ?? "");
  }
  return attrs;
}

/** Text of the id/class/rel attributes, used for heuristic matching. */
export function attrText(tag: TagToken): string {
  return `${tag.attrs.id ?? ""} ${tag.attrs.class ?? ""} ${tag.attrs.rel ?? ""}`.trim();
}

/**
 * Walk the tags of a document. Raw-text elements (script/style/...) are
 * skipped entirely so their contents can never be mistaken for markup.
 */
function* scanTags(html: string, from = 0): Generator<TagToken> {
  const re = /<(\/?)([a-zA-Z][a-zA-Z0-9-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
  re.lastIndex = from;

  let match: RegExpExecArray | null;
  while ((match = re.exec(html))) {
    const name = match[2].toLowerCase();
    const closing = match[1] === "/";
    const rawAttrs = match[3] ?? "";
    const selfClosing = /\/\s*$/.test(rawAttrs);

    if (!closing && !selfClosing && RAW_TEXT_TAGS.has(name)) {
      const closeRe = new RegExp(`</${name}\\s*>`, "gi");
      closeRe.lastIndex = re.lastIndex;
      const close = closeRe.exec(html);
      if (close) re.lastIndex = closeRe.lastIndex;
      continue;
    }

    yield {
      name,
      closing,
      selfClosing,
      attrs: parseAttributes(rawAttrs),
      start: match.index,
      end: re.lastIndex,
    };
  }
}

/** First opening tag matching the predicate (void tags included). */
export function findFirstTag(html: string, match: (tag: TagToken) => boolean): TagToken | null {
  for (const token of scanTags(html)) {
    if (!token.closing && match(token)) return token;
  }
  return null;
}

export type ExtractedElement = {
  inner: string;
  outer: string;
  token: TagToken;
};

/**
 * Extract the first non-void element whose opening tag matches, tracking
 * nested elements of the same tag name so the inner HTML is balanced.
 */
export function extractFirstElement(
  html: string,
  match: (tag: TagToken) => boolean,
): ExtractedElement | null {
  for (const token of scanTags(html)) {
    if (token.closing || token.selfClosing || VOID_TAGS.has(token.name)) continue;
    if (!match(token)) continue;

    let depth = 1;
    for (const next of scanTags(html, token.end)) {
      if (next.name !== token.name) continue;
      if (next.closing) {
        depth -= 1;
      } else if (!next.selfClosing && !VOID_TAGS.has(next.name)) {
        depth += 1;
      }
      if (depth === 0) {
        return {
          inner: html.slice(token.end, next.start),
          outer: html.slice(token.start, next.end),
          token,
        };
      }
    }
    return null;
  }
  return null;
}

/** Extract every non-void element matching the predicate (document order). */
export function extractAllElements(
  html: string,
  match: (tag: TagToken) => boolean,
  max = 100,
): Array<{ inner: string; outer: string }> {
  const results: Array<{ inner: string; outer: string }> = [];
  let rest = html;

  while (results.length < max) {
    const found = extractFirstElement(rest, match);
    if (!found) break;
    results.push({ inner: found.inner, outer: found.outer });
    rest = rest.slice(found.token.start + found.outer.length);
  }

  return results;
}

/**
 * Remove every element matching the predicate (including its content).
 * Unbalanced markup degrades to removing just the opening tag. Bounded by a
 * guard so malformed pages cannot loop forever.
 */export function removeElements(html: string, match: (tag: TagToken) => boolean): string {
  let result = html;

  for (let guard = 0; guard < 100; guard++) {
    let removed = false;

    for (const token of scanTags(result)) {
      if (token.closing || !match(token)) continue;

      if (token.selfClosing || VOID_TAGS.has(token.name)) {
        result = result.slice(0, token.start) + result.slice(token.end);
      } else {
        let end = -1;
        let depth = 1;
        for (const next of scanTags(result, token.end)) {
          if (next.name !== token.name) continue;
          if (next.closing) depth -= 1;
          else if (!next.selfClosing && !VOID_TAGS.has(next.name)) depth += 1;
          if (depth === 0) {
            end = next.end;
            break;
          }
        }
        result = end < 0
          ? result.slice(0, token.start) + result.slice(token.end)
          : result.slice(0, token.start) + result.slice(end);
      }

      removed = true;
      break;
    }

    if (!removed) break;
  }

  return result;
}

export type ExtractedLink = {
  href: string;
  text: string;
  attrs: Record<string, string>;
};

/** All anchors resolved against a base URL, in document order. */
export function extractLinks(html: string, baseUrl: string | URL): ExtractedLink[] {
  const links: ExtractedLink[] = [];
  const re = /<a\b((?:"[^"]*"|'[^']*'|[^>"'])*)>([\s\S]*?)<\/a>/gi;

  let match: RegExpExecArray | null;
  while ((match = re.exec(html))) {
    const attrs = parseAttributes(match[1]);
    const rawHref = attrs.href?.trim();
    if (!rawHref || rawHref.startsWith("#")) continue;
    if (/^(javascript|mailto|tel|data):/i.test(rawHref)) continue;

    let href: string;
    try {
      href = new URL(rawHref, baseUrl).toString();
    } catch {
      continue;
    }

    links.push({ href, text: collapseWhitespace(stripTags(match[2])), attrs });
  }

  return links;
}

/** `<meta>` content by name/property, first match wins. */
export function getMetaContent(html: string, keys: readonly string[]): string | null {
  const wanted = new Set(keys.map((key) => key.toLowerCase()));
  const re = /<meta\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/gi;

  for (const match of html.matchAll(re)) {
    const attrs = parseAttributes(match[1]);
    const name = (attrs.property ?? attrs.name ?? attrs.itemprop ?? "").toLowerCase();
    if (wanted.has(name) && attrs.content) return attrs.content.trim();
  }
  return null;
}

/** The `<title>` text, stripped of tags/entities. */
export function getDocumentTitle(html: string): string | null {
  const match = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (!match) return null;
  const title = stripTags(match[1]);
  return title.length > 0 ? title : null;
}

/** Plain text of an HTML fragment. Block boundaries become newlines. */
export function stripTags(html: string): string {
  const withoutNoise = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(?:p|div|section|article|h[1-6]|li|ul|ol|blockquote|tr|td|th|pre)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");

  return decodeHtmlEntities(withoutNoise)
    .replace(/\u00a0/g, " ")
    .replace(/[ \t\f\v]+/g, " ")
    .split("\n")
    .map((line) => line.trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Collapse runs of whitespace to single spaces. */
export function collapseWhitespace(input: string): string {
  return input.replace(/\s+/g, " ").trim();
}
