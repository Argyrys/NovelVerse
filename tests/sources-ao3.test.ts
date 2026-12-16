import { describe, expect, it } from "vitest";
import { ao3TagPath, cleanWorkTitle, createAo3Adapter, parseAo3WorkListing } from "@/integrations/sources/adapters/ao3";
import { languageCode } from "@/integrations/sources/languages";
import type { FetchLike } from "@/integrations/sources/types";
import { stripTags } from "@/integrations/sources/html";

const BASE = "https://ao3.example";

const WORK_HTML = `<!DOCTYPE html>
<html>
<head><title>The Dragon's Apprentice - Chapter 1 - Qing Yu - Original Work | Archive of Our Own</title></head>
<body>
<div id="main" class="works-show region">
  <div id="workskin">
    <div class="preface group">
      <h2 class="title heading">The Dragon's Apprentice</h2>
      <h3 class="byline heading">by <a rel="author" href="/users/qing-yu/pseuds/Qing%20Yu">Qing Yu</a></h3>
      <div class="summary module" role="complementary">
        <h6 class="landmark heading">Summary</h6>
        <blockquote class="userstuff"><p>A blacksmith &amp; a dragon rewrite fate.</p></blockquote>
      </div>
      <dl class="tags commas">
        <dt class="rating tags">Rating:</dt><dd class="rating tags"><a class="tag" href="/tags/Teen%20And%20Up%20Audiences">Teen And Up Audiences</a></dd>
        <dt class="warning tags">Archive Warning:</dt><dd class="warning tags"><a class="tag" href="/tags/No%20Archive%20Warnings%20Apply">No Archive Warnings Apply</a></dd>
        <dt class="fandom tags">Fandom:</dt><dd class="fandom tags"><a class="tag" href="/tags/Original%20Work">Original Work</a></dd>
        <dt class="freeform tags">Additional Tags:</dt><dd class="freeform tags"><a class="tag" href="/tags/Fanfiction">Fanfiction</a><a class="tag" href="/tags/Fantasy">Fantasy</a><a class="tag" href="/tags/Slow%20Burn">Slow Burn</a></dd>
      </dl>
      <dl class="stats">
        <dt class="language">Language:</dt><dd class="language" lang="en">English</dd>
        <dt class="words">Words:</dt><dd class="words">12,345</dd>
        <dt class="chapters">Chapters:</dt><dd class="chapters"><a href="/works/111/chapters/1001">2</a>/2</dd>
      </dl>
    </div>
    <div id="chapters" class="userstuff module" role="article">
      <div class="chapter" id="chapter-1">
        <div class="chapter preface group"><h3 class="title">Chapter 1: The Forge</h3></div>
        <div class="userstuff module" role="article">
          <h3 class="landmark heading">Chapter Text</h3>
          <p>The forge was hot &amp; loud.</p>
          <p>The dragon <em>hummed</em>.</p>
        </div>
        <div class="chapter end notes module">
          <h3 class="landmark heading">Chapter End Notes</h3>
          <blockquote class="userstuff"><p>Thanks for reading! Kudos are appreciated.</p></blockquote>
        </div>
      </div>
    </div>
    <div id="chapter_index">
      <select id="selected_id" name="selected_id">
        <option value="/works/111/chapters/1001">1. The Forge</option>
        <option value="/works/111/chapters/1002">2. Embers</option>
      </select>
    </div>
  </div>
</div>
</body>
</html>`;

const GATE_HTML = `<!DOCTYPE html>
<html><body>
<div id="main" class="works-show region">
  <h2 class="landmark heading">Adult Content Warning</h2>
  <p class="caution notice">This work could have adult content. If you continue, you have agreed that you are willing to see such content.</p>
  <ul class="actions"><li><a href="/works/111/chapters/1001?view_adult=true">Yes, Continue</a></li></ul>
</div>
</body></html>`;

function htmlResponse(html: string): Response {
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
}

const LISTING_HTML = `<html><body><ol class="work index group">
<li id="work_111" class="work blurb group work-111 user-1" role="article">
  <div class="header module">
    <h4 class="heading"><a href="/works/111">The Forge</a> by <a rel="author" href="/users/qing-yu/pseuds/Qing%20Yu">Qing Yu</a></h4>
    <h5 class="fandoms heading"><span class="landmark">Fandoms:</span> <a class="tag" href="/tags/Original%20Work/works">Original Work</a></h5>
    <ul class="required-tags">
      <li><a class="help" href="/help/symbols_key"><span class="rating-teen rating" title="Teen And Up Audiences"><span class="text">Teen And Up Audiences</span></span></a></li>
      <li><a class="help" href="/help/symbols_key"><span class="warning-no warnings" title="No Archive Warnings Apply"><span class="text">No Archive Warnings Apply</span></span></a></li>
      <li><a class="help" href="/help/symbols_key"><span class="category-slash category" title="M/M"><span class="text">M/M</span></span></a></li>
      <li><a class="help" href="/help/symbols_key"><span class="complete-no iswip" title="Work in Progress"><span class="text">Work in Progress</span></span></a></li>
    </ul>
    <p class="datetime">16 Dec 2026</p>
  </div>
  <h6 class="landmark heading">Tags</h6>
  <ul class="tags commas">
    <li class="warnings"><strong><a class="tag" href="/tags/No%20Archive%20Warnings%20Apply/works">No Archive Warnings Apply</a></strong></li>
    <li class="relationships"><a class="tag" href="/tags/Tessa*s*Drago/works">Tessa/Drago</a></li>
    <li class="freeforms"><a class="tag" href="/tags/Slow%20Burn/works">Slow Burn</a></li>
  </ul>
  <h6 class="landmark heading">Summary</h6>
  <blockquote class="userstuff summary"><p>A blacksmith &amp; a dragon rewrite fate.</p></blockquote>
  <dl class="stats">
    <dt class="language">Language:</dt><dd class="language" lang="en">English</dd>
    <dt class="words">Words:</dt><dd class="words">1,234</dd>
  </dl>
</li>
<li id="work_112" class="work blurb group" role="article">
  <div class="header module">
    <h4 class="heading"><a href="/works/112">Embers</a> by <a rel="author" href="/users/anon">Anonymous</a></h4>
    <ul class="required-tags"><li><a class="help" href="/help/symbols_key"><span class="complete-yes iswip" title="Complete Work"><span class="text">Completed</span></span></a></li></ul>
  </div>
</li>
</ol></body></html>`;

function routedFetch(routes: Array<{ match: RegExp; response: () => Response }>, calls: string[] = []): FetchLike {
  return async (url) => {
    calls.push(url);
    const route = routes.find((candidate) => candidate.match.test(url));
    if (!route) throw new Error(`Unexpected fetch: ${url}`);
    return route.response();
  };
}

describe("AO3 adapter", () => {
  it("only supports allowlisted hosts and work paths", () => {
    const adapter = createAo3Adapter({ baseUrl: BASE });
    expect(adapter.supports(new URL(`${BASE}/works/111`))).toBe(true);
    expect(adapter.supports(new URL(`${BASE}/works/111/chapters/1001`))).toBe(true);
    expect(adapter.supports(new URL(`${BASE}/tags/Fantasy`))).toBe(false);
    expect(adapter.supports(new URL("https://evil.example/works/111"))).toBe(false);
    expect(adapter.supports(new URL("ftp://ao3.example/works/111"))).toBe(false);
  });

  it("canonicalizes chapter URLs to the work page", () => {
    const adapter = createAo3Adapter({ baseUrl: BASE });
    expect(adapter.canonicalNovelUrl(new URL(`${BASE}/works/111/chapters/1001?view_adult=true`)).toString()).toBe(
      `${BASE}/works/111`,
    );
    expect(adapter.externalIdFromUrl(new URL(`${BASE}/works/111/chapters/1001`))).toBe("ao3.example:111");
  });

  it("parses work metadata and the chapter index", async () => {
    const adapter = createAo3Adapter({ baseUrl: BASE });
    const fetchImpl = routedFetch([{ match: /\/works\/111/, response: () => htmlResponse(WORK_HTML) }]);

    const bundle = await adapter.fetchNovel(new URL(`${BASE}/works/111`), { fetch: fetchImpl });

    expect(bundle.metadata).toMatchObject({
      externalId: "ao3.example:111",
      title: "The Dragon's Apprentice",
      author: "Qing Yu",
      language: "en",
      status: "Completed",
      url: `${BASE}/works/111`,
    });
    expect(bundle.metadata.synopsis).toContain("blacksmith & a dragon");
    expect(bundle.metadata.tags).toEqual(
      expect.arrayContaining(["Fanfiction", "Fantasy", "Slow Burn", "Teen And Up Audiences"]),
    );
    expect(bundle.chapters.map((chapter) => chapter.number)).toEqual([1, 2]);
    expect(bundle.chapters[0].url).toBe(`${BASE}/works/111/chapters/1001`);
  });

  it("extracts chapter text without end notes", async () => {
    const adapter = createAo3Adapter({ baseUrl: BASE });
    const fetchImpl = routedFetch([{ match: /\/works\/111/, response: () => htmlResponse(WORK_HTML) }]);

    const chapter = await adapter.fetchChapter(
      { externalId: "/works/111/chapters/1001", url: `${BASE}/works/111/chapters/1001`, title: "1. The Forge", number: 1 },
      { fetch: fetchImpl },
    );

    const text = stripTags(chapter.content);
    expect(chapter.title).toBe("Chapter 1: The Forge");
    expect(text).toContain("forge was hot & loud");
    expect(chapter.content).toContain("<em>hummed</em>");
    expect(text).not.toContain("Chapter Text");
    expect(text).not.toContain("Kudos are appreciated");
  });

  it("acknowledges the adult-content gate and follows the continue link", async () => {
    const adapter = createAo3Adapter({ baseUrl: BASE });
    const calls: string[] = [];
    const fetchImpl = routedFetch(
      [
        { match: /view_adult=true/, response: () => htmlResponse(WORK_HTML) },
        { match: /\/works\/111$/, response: () => htmlResponse(GATE_HTML) },
      ],
      calls,
    );

    const bundle = await adapter.fetchNovel(new URL(`${BASE}/works/111`), { fetch: fetchImpl });

    expect(bundle.metadata.title).toBe("The Dragon's Apprentice");
    expect(calls[0]).toBe(`${BASE}/works/111`);
    expect(calls[1]).toBe(`${BASE}/works/111/chapters/1001?view_adult=true`);
  });

  it("rejects non-work URLs before fetching", async () => {
    const adapter = createAo3Adapter({ baseUrl: BASE });
    const fetchImpl: FetchLike = async () => {
      throw new Error("should not fetch");
    };

    await expect(adapter.fetchNovel(new URL(`${BASE}/tags/Fantasy`), { fetch: fetchImpl })).rejects.toMatchObject({
      code: "INVALID_SOURCE_URL",
    });
  });

  it("maps language names and cleans titles", () => {
    expect(languageCode("English")).toBe("en");
    expect(languageCode("中文")).toBe("zh");
    expect(languageCode(null)).toBeNull();
    expect(cleanWorkTitle("The Dragon's Apprentice | Archive of Our Own")).toBe("The Dragon's Apprentice");
  });

  it("parses work listing pages into catalog metadata", () => {
    const items = parseAo3WorkListing(LISTING_HTML, new URL(`${BASE}/tags/M*s*M/works?page=1`));

    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      externalId: "ao3.example:111",
      title: "The Forge",
      author: "Qing Yu",
      language: "en",
      status: "Work in Progress",
      url: `${BASE}/works/111`,
    });
    expect(items[0].tags).toEqual(
      expect.arrayContaining([
        "Teen And Up Audiences",
        "M/M",
        "Original Work",
        "Slow Burn",
        "Tessa/Drago",
      ]),
    );
    expect(items[0].synopsis).toContain("blacksmith & a dragon");
    expect(items[1]).toMatchObject({ externalId: "ao3.example:112", status: "Completed" });
  });

  it("encodes AO3 tag paths", () => {
    expect(ao3TagPath("M/M")).toBe("M*s*M");
    expect(ao3TagPath("Gen")).toBe("Gen");
    expect(ao3TagPath("A B")).toBe("A%20B");
  });
});
