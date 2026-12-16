/**
 * Source adapter contract.
 *
 * Aggregation sources are pluggable adapters (the `Source.adapter` column
 * stores their key). An adapter knows how to read one family of sites and
 * returns normalized data; it never touches the database and it never
 * decides what may be stored. Rights/permission decisions belong to
 * `src/modules/sources/rights.ts`, and persistence to
 * `src/modules/sources/import.ts`.
 *
 * Adapters are also the SSRF boundary: `supports()` must allowlist hosts,
 * and fetches (redirects included) only ever go to allowed hosts.
 */

/** Minimal fetch shape so tests can inject responses without a network. */
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export type FetchContext = {
  fetch: FetchLike;
  userAgent?: string;
  timeoutMs?: number;
};

/** Normalized novel metadata. Everything here is metadata, never chapter text. */
export type SourceNovelMetadata = {
  /** Stable id within the source (used for dedupe + NovelSource.sourceNovelId). */
  externalId: string;
  /** Canonical page URL of the novel on the source. */
  url: string;
  title: string;
  altTitle: string | null;
  author: string | null;
  synopsis: string;
  coverUrl: string | null;
  /** Raw status text from the page ("Ongoing", "Completed", ...). */
  status: string | null;
  /** Language of the hosted text. MTL sites serve machine-translated English. */
  language: string | null;
  tags: string[];
  genres: string[];
  /** Human-readable credit line, e.g. "Qing Yu (machine translation via MTL)". */
  attribution: string;
};

export type SourceChapterRef = {
  /** Stable id within the source for this chapter. */
  externalId: string;
  url: string;
  title: string;
  /** Parsed chapter number, or null when the source does not expose one. */
  number: number | null;
};

export type SourceNovelBundle = {
  metadata: SourceNovelMetadata;
  chapters: SourceChapterRef[];
};

export type SourceChapterContent = {
  externalId: string;
  url: string;
  title: string;
  /** Cleaned HTML (or plain text); sanitized again before it is stored. */
  content: string;
};

export interface SourceAdapter {
  /** Stable key also stored on `Source.adapter` / `Source.key`. */
  readonly key: string;
  readonly name: string;
  readonly baseUrl: string;
  readonly attribution: string;
  readonly rateLimitPerMinute: number;
  /** True when the adapter may fetch this URL (protocol + host allowlist). */
  supports(url: URL): boolean;
  /** Canonical novel page URL for a novel or chapter URL. */
  canonicalNovelUrl(url: URL): URL;
  /** Stable novel id parsed out of a URL. */
  externalIdFromUrl(url: URL): string;
  fetchNovel(url: URL, ctx: FetchContext): Promise<SourceNovelBundle>;
  fetchChapter(ref: SourceChapterRef, ctx: FetchContext): Promise<SourceChapterContent>;
}

/**
 * Adapter failure with an HTTP-ish status so the API layer can map it to the
 * project's error envelope (`ApiError`) without adapters importing server code.
 */
export class SourceError extends Error {
  constructor(
    message: string,
    public readonly httpStatus: number = 502,
    public readonly code: string = "SOURCE_ERROR",
  ) {
    super(message);
    this.name = "SourceError";
  }
}
