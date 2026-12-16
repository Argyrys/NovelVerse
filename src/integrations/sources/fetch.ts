/**
 * Shared HTTP plumbing for source adapters.
 *
 * All adapter requests go through `fetchHtmlPage`, which:
 *  - only fetches http(s) URLs on an allowlisted host set,
 *  - follows redirects manually and re-checks every hop against the same
 *    allowlist (an open redirect cannot escape it),
 *  - caps the response size and applies a timeout,
 *  - sends a descriptive user agent (and any adapter-specific headers, such
 *    as AO3's adult-content acknowledgement cookie).
 */

import { SourceError, type FetchContext } from "./types";

const DEFAULT_USER_AGENT = "NovelVerse/1.0 (+https://novelverse.app; source importer)";
const DEFAULT_MAX_BYTES = 5_000_000;
const DEFAULT_MAX_REDIRECTS = 3;

/** Base host plus its www./bare variant and any configured extra hosts. */
export function hostAllowlist(baseUrl: URL, extraHosts: Iterable<string> = []): Set<string> {
  const hosts = new Set<string>();
  const host = baseUrl.hostname.toLowerCase();
  const bare = host.replace(/^www\./, "");
  hosts.add(host);
  hosts.add(bare);
  hosts.add(`www.${bare}`);
  for (const extra of extraHosts) {
    const value = extra.trim().toLowerCase();
    if (value) hosts.add(value);
  }
  return hosts;
}

/** Parse a comma-separated host list from configuration. */
export function parseHostList(raw: string | undefined | null): string[] {
  return (raw ?? "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
}

/** Parse and validate an http(s) base URL from configuration. */
export function normalizeHttpBaseUrl(raw: string): URL {
  const url = new URL(raw);
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Source base URL must be http(s), got "${url.protocol}".`);
  }
  return url;
}

export function assertAllowedUrl(url: URL, allowedHosts: ReadonlySet<string>): void {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new SourceError("Only http(s) source URLs are supported.", 400, "INVALID_SOURCE_URL");
  }
  if (!allowedHosts.has(url.hostname.toLowerCase())) {
    throw new SourceError(`Host "${url.hostname}" is not an allowed source host.`, 400, "INVALID_SOURCE_URL");
  }
}

export type FetchHtmlOptions = {
  allowedHosts: ReadonlySet<string>;
  /** Extra request headers (adapter-specific cookies, accept overrides, ...). */
  headers?: Record<string, string>;
  /** Defaults to GET. JSON APIs sometimes need POST. */
  method?: string;
  body?: string;
  maxBytes?: number;
  maxRedirects?: number;
};

/** Fetch an HTML page with allowlist, redirect, size and timeout guards. */
export async function fetchHtmlPage(
  url: URL,
  ctx: FetchContext,
  options: FetchHtmlOptions,
): Promise<{ html: string; finalUrl: URL }> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  let current = url;

  for (let attempt = 0; attempt <= maxRedirects; attempt++) {
    assertAllowedUrl(current, options.allowedHosts);

    const response = await ctx.fetch(current.toString(), {
      method: options.method ?? "GET",
      body: options.body,
      headers: {
        "user-agent": ctx.userAgent ?? DEFAULT_USER_AGENT,
        accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.8",
        "accept-language": "en",
        ...options.headers,
      },
      redirect: "manual",
      signal: AbortSignal.timeout(ctx.timeoutMs ?? 20_000),
    });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location");
      if (!location) {
        throw new SourceError(`Source redirected without a location (${response.status}).`, 502, "SOURCE_FETCH_FAILED");
      }
      current = new URL(location, current);
      continue;
    }

    if (!response.ok) {
      if (response.status === 429) {
        const retryAfter = response.headers.get("retry-after");
        throw new SourceError(
          `Source rate limited the request${retryAfter ? ` (retry after ${retryAfter}s)` : ""}.`,
          429,
          "SOURCE_RATE_LIMITED",
        );
      }
      throw new SourceError(
        `Source responded with HTTP ${response.status}.`,
        response.status === 404 ? 404 : 502,
        response.status === 404 ? "SOURCE_NOT_FOUND" : "SOURCE_FETCH_FAILED",
      );
    }

    const declaredLength = Number(response.headers.get("content-length") ?? 0);
    if (declaredLength > maxBytes) {
      throw new SourceError("Source page is too large to import.", 413, "SOURCE_PAGE_TOO_LARGE");
    }

    const html = await response.text();
    if (html.length > maxBytes) {
      throw new SourceError("Source page is too large to import.", 413, "SOURCE_PAGE_TOO_LARGE");
    }
    return { html, finalUrl: current };
  }

  throw new SourceError("Source redirected too many times.", 502, "SOURCE_FETCH_FAILED");
}

/**
 * Fetch and parse a JSON endpoint with the same allowlist/redirect/size
 * guards as HTML pages. An empty body means "not found" (some APIs answer
 * unknown ids with HTTP 200 and an empty payload).
 */
export async function fetchJsonPage<T>(
  url: URL,
  ctx: FetchContext,
  options: FetchHtmlOptions,
): Promise<T> {
  const { html } = await fetchHtmlPage(url, ctx, {
    ...options,
    headers: { accept: "application/json, text/plain, */*", ...options.headers },
  });
  if (!html.trim()) {
    throw new SourceError("The source returned an empty response.", 404, "SOURCE_NOT_FOUND");
  }
  try {
    return JSON.parse(html) as T;
  } catch {
    throw new SourceError("The source returned invalid JSON.", 502, "SOURCE_PARSE_FAILED");
  }
}
