import { describe, expect, it } from "vitest";
import {
  cleanTitle,
  createMtlAdapter,
  isBoilerplateLine,
} from "@/integrations/sources/adapters/mtl";
import {
  decodeHtmlEntities,
  extractFirstElement,
  extractLinks,
  getMetaContent,
  parseAttributes,
  stripTags,
} from "@/integrations/sources/html";
import type { FetchLike } from "@/integrations/sources/types";
import { decideImport, grantedCapabilities } from "@/modules/sources/rights";
import {
  buildNovelDescription,
  detectAdult,
  detectOriginalLanguage,
  mapSourceStatus,
  partitionTaxonomy,
  uniqueBySlug,
} from "@/modules/sources/mapping";
import { sourceImportSchema } from "@/modules/sources/schema";

const BASE = "https://mtl.example";

const NOVEL_HTML = `<!doctype html>
<html>
<head>
  <title>The Dragon&#39;s Apprentice - MTL Novel</title>
  <meta property="og:title" content="The Dragon&#39;s Apprentice" />
  <meta property="og:description" content="A fanfic where a blacksmith &amp; a dragon rewrite fate." />
  <meta property="og:image" content="https://cdn.mtl.example/covers/dragon.jpg" />
  <meta name="keywords" content="Fanfiction, Chinese Novel, Slow Burn" />
</head>
<body>
  <header class="site-header"><nav><a href="/genre/fantasy/">Fantasy</a></nav></header>
  <h1 class="entry-title">The Dragon&#39;s Apprentice</h1>
  <div class="novel-info">
    <span class="author">Author: <a href="/author/qing-yu/">Qing Yu</a></span>
    <span class="status">Status: Ongoing</span>
  </div>
  <div class="summary"><p>A fanfic where a blacksmith &amp; a dragon rewrite fate.</p></div>
  <div class="tags">
    <a href="/tag/fanfiction/">Fanfiction</a>
    <a href="/tag/slow-burn/">Slow Burn</a>
    <a href="/tag/mature/">Mature</a>
  </div>
  <ul id="chapter-list">
    <li><a href="/the-dragons-apprentice/chapter-2/">Chapter 2: Embers</a></li>
    <li><a href="/the-dragons-apprentice/chapter-1/">Chapter 1: The Forge</a></li>
  </ul>
  <div class="pagination"><a href="/the-dragons-apprentice/?page=2">Next</a></div>
</body>
</html>`;

const CHAPTER_HTML = `<html>
<head><title>Chapter 1: The Forge - The Dragon's Apprentice</title></head>
<body>
  <header class="site-header"><nav><a href="/">Home</a></nav></header>
  <h1 class="chapter-title">Chapter 1: The Forge</h1>
  <div id="chapter-content">
    <p>The forge was hot &amp; loud.</p>
    <div class="ads"><a href="https://ads.example">Buy swords now</a></div>
    <p>Please read at mtlnovel.com for the latest updates.</p>
    <p>The dragon <em>hummed</em>.</p>
  </div>
  <footer class="site-footer">Donate to our patreon</footer>
</body>
</html>`;

function htmlResponse(html: string): Response {
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
}

/** Route responses by URL and record the requested URLs. */
function routedFetch(routes: Array<{ match: RegExp; response: () => Response }>, calls: string[] = []): FetchLike {
  return async (url) => {
    calls.push(url);
    const route = routes.find((candidate) => candidate.match.test(url));
    if (!route) throw new Error(`Unexpected fetch: ${url}`);
    return route.response();
  };
}

describe("html helpers", () => {
  it("decodes named and numeric entities", () => {
    expect(decodeHtmlEntities("a &amp; b &#65; &#x42; &unknown;")).toBe("a & b A B &unknown;");
  });

  it("parses attributes with either quote style", () => {
    expect(parseAttributes(`href="/x" class='y' data-id=7`)).toEqual({
      href: "/x",
      class: "y",
      "data-id": "7",
    });
  });

  it("reads meta tags regardless of attribute order", () => {
    expect(getMetaContent(`<meta content="x" property="og:title">`, ["og:title"])).toBe("x");
    expect(getMetaContent(`<meta property="og:title" content="y">`, ["og:title"])).toBe("y");
    expect(getMetaContent(`<meta name="description" content="z">`, ["og:title"])).toBeNull();
  });

  it("converts markup to readable text", () => {
    expect(stripTags("<p>Hello <strong>world</strong></p><p>Second</p>")).toBe("Hello world\nSecond");
  });

  it("extracts balanced elements", () => {
    const html = `<div id="a"><div class="inner">one</div><div>two</div></div><p>after</p>`;
    const found = extractFirstElement(html, (tag) => tag.attrs.id === "a");
    expect(found?.inner).toBe(`<div class="inner">one</div><div>two</div>`);
  });

  it("resolves links and skips non-fetchable hrefs", () => {
    const links = extractLinks(
      `<a href="/one"> One </a><a href="javascript:void(0)">bad</a><a href="#hash">skip</a>`,
      "https://example.test/base/",
    );
    expect(links).toHaveLength(1);
    expect(links[0]).toMatchObject({ href: "https://example.test/one", text: "One" });
  });
});

describe("MTL adapter", () => {
  it("only supports allowlisted hosts over http(s)", () => {
    const adapter = createMtlAdapter({ baseUrl: BASE });
    expect(adapter.supports(new URL(`${BASE}/foo/`))).toBe(true);
    expect(adapter.supports(new URL("https://www.mtl.example/foo/"))).toBe(true);
    expect(adapter.supports(new URL("https://evil.example/foo/"))).toBe(false);
    expect(adapter.supports(new URL("ftp://mtl.example/foo"))).toBe(false);
  });

  it("canonicalizes chapter URLs to the novel page", () => {
    const adapter = createMtlAdapter({ baseUrl: BASE });
    expect(adapter.canonicalNovelUrl(new URL(`${BASE}/novel/abc/chapter/5/`)).toString()).toBe(
      `${BASE}/novel/abc/`,
    );
    expect(adapter.externalIdFromUrl(new URL(`${BASE}/the-dragons-apprentice/chapter-2/`))).toBe(
      "the-dragons-apprentice",
    );
  });

  it("parses metadata and orders chapters by number", async () => {
    const adapter = createMtlAdapter({ baseUrl: BASE });
    const fetchImpl = routedFetch([{ match: /the-dragons-apprentice/, response: () => htmlResponse(NOVEL_HTML) }]);

    const bundle = await adapter.fetchNovel(new URL(`${BASE}/the-dragons-apprentice/`), { fetch: fetchImpl });

    expect(bundle.metadata).toMatchObject({
      externalId: "the-dragons-apprentice",
      title: "The Dragon's Apprentice",
      author: "Qing Yu",
      coverUrl: "https://cdn.mtl.example/covers/dragon.jpg",
      status: "Ongoing",
      language: "en",
    });
    expect(bundle.metadata.synopsis).toContain("blacksmith & a dragon");
    expect(bundle.metadata.genres).toContain("Fantasy");
    expect(bundle.metadata.tags).toContain("Slow Burn");

    expect(bundle.chapters.map((chapter) => chapter.number)).toEqual([1, 2]);
    expect(bundle.chapters.map((chapter) => chapter.url)).toEqual([
      `${BASE}/the-dragons-apprentice/chapter-1/`,
      `${BASE}/the-dragons-apprentice/chapter-2/`,
    ]);
  });

  it("fetches the novel page when given a chapter URL", async () => {
    const adapter = createMtlAdapter({ baseUrl: BASE });
    const calls: string[] = [];
    const fetchImpl = routedFetch(
      [{ match: /the-dragons-apprentice/, response: () => htmlResponse(NOVEL_HTML) }],
      calls,
    );

    await adapter.fetchNovel(new URL(`${BASE}/the-dragons-apprentice/chapter-2/`), { fetch: fetchImpl });
    expect(calls[0]).toBe(`${BASE}/the-dragons-apprentice/`);
  });

  it("extracts chapter text without ads or watermarks", async () => {
    const adapter = createMtlAdapter({ baseUrl: BASE });
    const fetchImpl = routedFetch([{ match: /chapter-1/, response: () => htmlResponse(CHAPTER_HTML) }]);

    const chapter = await adapter.fetchChapter(
      {
        externalId: "chapter-1",
        url: `${BASE}/the-dragons-apprentice/chapter-1/`,
        title: "Chapter 1",
        number: 1,
      },
      { fetch: fetchImpl },
    );

    const text = stripTags(chapter.content);
    expect(text).toContain("forge was hot & loud");
    expect(chapter.content).toContain("<em>hummed</em>");
    expect(text).not.toContain("Buy swords");
    expect(text).not.toContain("Please read at");
    expect(text).not.toContain("Donate");
  });

  it("maps HTTP failures to SourceError", async () => {
    const adapter = createMtlAdapter({ baseUrl: BASE });
    const fetchImpl: FetchLike = async () => new Response("missing", { status: 404 });

    await expect(
      adapter.fetchNovel(new URL(`${BASE}/gone/`), { fetch: fetchImpl }),
    ).rejects.toMatchObject({ httpStatus: 404, code: "SOURCE_NOT_FOUND" });
  });

  it("refuses redirects to hosts outside the allowlist", async () => {
    const adapter = createMtlAdapter({ baseUrl: BASE });
    const fetchImpl: FetchLike = async () =>
      new Response(null, { status: 302, headers: { location: "https://evil.example/x/" } });

    await expect(
      adapter.fetchNovel(new URL(`${BASE}/the-dragons-apprentice/`), { fetch: fetchImpl }),
    ).rejects.toMatchObject({ code: "INVALID_SOURCE_URL" });
  });

  it("cleans titles and recognizes watermark lines", () => {
    expect(cleanTitle("The Dragon's Apprentice - MTL Novel")).toBe("The Dragon's Apprentice");
    expect(isBoilerplateLine("Please read at mtlnovel.com for updates.")).toBe(true);
    expect(isBoilerplateLine("The dragon roared.")).toBe(false);
  });
});

describe("source rights gate", () => {
  it("allows metadata with the METADATA capability", () => {
    expect(decideImport({ requested: "metadata", granted: ["METADATA"] })).toMatchObject({
      allowed: true,
      storesChapterText: false,
    });
  });

  it("requires FULL_TEXT and a rights confirmation for chapter text", () => {
    expect(
      decideImport({ requested: "content", granted: ["FULL_TEXT"], rightsConfirmed: false }),
    ).toMatchObject({ allowed: false, code: "RIGHTS_NOT_CONFIRMED" });
    expect(
      decideImport({ requested: "content", granted: [], rightsConfirmed: true }),
    ).toMatchObject({ allowed: false, code: "SOURCE_CAPABILITY_DENIED" });
    expect(
      decideImport({ requested: "content", granted: ["FULL_TEXT"], rightsConfirmed: true }),
    ).toMatchObject({ allowed: true, storesChapterText: true });
  });

  it("gates chapter listing on its own capability", () => {
    expect(decideImport({ requested: "chapter_list", granted: ["METADATA"] })).toMatchObject({
      allowed: false,
    });
    expect(decideImport({ requested: "chapter_list", granted: ["CHAPTER_LISTING"] })).toMatchObject({
      allowed: true,
    });
  });

  it("drops unknown or revoked capabilities", () => {
    expect(
      grantedCapabilities([
        { capability: "FULL_TEXT", granted: true },
        { capability: "NOPE", granted: true },
        { capability: "METADATA", granted: false },
      ]),
    ).toEqual(["FULL_TEXT"]);
  });
});

describe("source mapping", () => {
  it("maps source status text", () => {
    expect(mapSourceStatus("Completed")).toBe("COMPLETED");
    expect(mapSourceStatus("Ongoing")).toBe("ONGOING");
    expect(mapSourceStatus("On Hiatus")).toBe("HIATUS");
    expect(mapSourceStatus("Dropped")).toBe("DROPPED");
    expect(mapSourceStatus(null)).toBe("ONGOING");
  });

  it("detects adult labels and original language hints", () => {
    expect(detectAdult(["Mature", "Slow Burn"])).toBe(true);
    expect(detectAdult(["Fantasy"])).toBe(false);
    expect(detectOriginalLanguage(["Chinese Novel"])).toBe("zh");
    expect(detectOriginalLanguage(["Fanfiction"])).toBeNull();
  });

  it("splits known genres from freeform tags", () => {
    const { genres, tags } = partitionTaxonomy(["Fantasy", "Slow Burn", "fantasy"], new Set(["fantasy"]));
    expect(genres).toEqual(["Fantasy"]);
    expect(tags).toEqual(["Slow Burn"]);
    expect(uniqueBySlug(["Slow Burn", "slow-burn", "Fanfiction"])).toEqual(["Slow Burn", "Fanfiction"]);
  });

  it("describes provenance honestly for metadata-only imports", () => {
    const description = buildNovelDescription({
      sourceName: "MTL",
      sourceUrl: "https://mtl.example/x/",
      author: "Qing Yu",
      attribution: "Qing Yu · machine translation",
      storedChapterText: false,
    });
    expect(description).toContain("metadata only");
    expect(description).toContain("https://mtl.example/x/");
    expect(description).toContain("Qing Yu");
  });
});

describe("source import schema", () => {
  it("requires a URL and applies safe defaults", () => {
    expect(sourceImportSchema.safeParse({}).success).toBe(false);
    expect(sourceImportSchema.parse({ url: `${BASE}/the-dragons-apprentice/` })).toMatchObject({
      importContent: false,
      rightsConfirmed: false,
      maxChapters: 30,
    });
  });

  it("bounds maxChapters and rejects non-URLs", () => {
    expect(sourceImportSchema.safeParse({ url: `${BASE}/x/`, maxChapters: 500 }).success).toBe(false);
    expect(sourceImportSchema.safeParse({ url: "not a url" }).success).toBe(false);
  });
});
