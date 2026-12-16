import { describe, expect, it } from "vitest";
import { createEfictionAdapter, efictionExternalId } from "@/integrations/sources/adapters/efiction";
import type { FetchLike } from "@/integrations/sources/types";
import { stripTags } from "@/integrations/sources/html";

const BASE = "https://ef.example";

const STORY_HTML = `<!doctype html>
<html>
<head><title>Story: The Forge | Some eFiction Archive</title></head>
<body>
<div id="pagetitle">
  <a href="viewstory.php?sid=42">The Forge</a>
  by <a href="viewuser.php?uid=7">quietauthor</a>
</div>
<div class="infobox">
  <div class="content">
    <span class="label">Summary:</span> A blacksmith &amp; a dragon rewrite fate.<br />
    <span class="label">Genres:</span> Fantasy, Romance<br />
    <span class="label">Rating:</span> Mature<br />
    <span class="label">Completed:</span> Yes<br />
    <span class="label">Language:</span> English<br />
    <span class="label">Characters:</span> Tessa, Drago<br />
  </div>
</div>
</body>
</html>`;

const TOC_HTML = `<html><body><div id="content">
<b>1.</b> <a href="#1">The Forge</a>
<b>2.</b> <a href="#2">Embers</a>
</div></body></html>`;

const CHAPTER_HTML = `<html><body>
<div class="chapter">
  <h2>Chapter 1: The Forge</h2>
  <p>The forge was hot &amp; loud.</p>
  <p>The dragon <em>hummed</em>.</p>
</div>
</body></html>`;

const WARNING_HTML = `<html><body>
<div class="errortext">This story is only visible if you accept the warning. <a href="viewstory.php?sid=42&warning=2">Continue</a></div>
</body></html>`;

const ERROR_HTML = `<html><body><div class="errortext">This story has not been validated.</div></body></html>`;

function htmlResponse(html: string): Response {
  return new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } });
}

function routedFetch(routes: Array<{ match: RegExp; response: () => Response }>, calls: string[] = []): FetchLike {
  return async (url) => {
    calls.push(url);
    const route = routes.find((candidate) => candidate.match.test(url));
    if (!route) throw new Error(`Unexpected fetch: ${url}`);
    return route.response();
  };
}

describe("eFiction adapter", () => {
  const adapter = createEfictionAdapter({ hosts: ["ef.example"] });

  it("only supports configured hosts and story URLs", () => {
    expect(adapter.supports(new URL(`${BASE}/viewstory.php?sid=42`))).toBe(true);
    expect(adapter.supports(new URL(`${BASE}/viewstory.php?sid=42&chapter=2`))).toBe(true);
    expect(adapter.supports(new URL(`${BASE}/index.php`))).toBe(false);
    expect(adapter.supports(new URL("https://other.example/viewstory.php?sid=42"))).toBe(false);
  });

  it("keeps the install prefix and host-qualifies ids", () => {
    const prefixed = createEfictionAdapter({ hosts: ["ef.example"] });
    expect(prefixed.canonicalNovelUrl(new URL(`${BASE}/fanfics/viewstory.php?sid=42&chapter=2`)).toString()).toBe(
      `${BASE}/fanfics/viewstory.php?sid=42`,
    );
    expect(prefixed.externalIdFromUrl(new URL(`${BASE}/viewstory.php?sid=42`))).toBe("ef.example:42");
    expect(efictionExternalId("www.ef.example", "42")).toBe("ef.example:42");
  });

  it("parses the infobox metadata and the TOC chapter list", async () => {
    const fetchImpl = routedFetch([
      { match: /index=1/, response: () => htmlResponse(TOC_HTML) },
      { match: /viewstory\.php/, response: () => htmlResponse(STORY_HTML) },
    ]);

    const bundle = await adapter.fetchNovel(new URL(`${BASE}/viewstory.php?sid=42`), { fetch: fetchImpl });

    expect(bundle.metadata).toMatchObject({
      externalId: "ef.example:42",
      title: "The Forge",
      author: "quietauthor",
      status: "Completed",
      language: "en",
      url: `${BASE}/viewstory.php?sid=42`,
    });
    expect(bundle.metadata.synopsis).toContain("blacksmith & a dragon");
    expect(bundle.metadata.genres).toEqual(expect.arrayContaining(["Fantasy", "Romance"]));
    expect(bundle.metadata.tags).toEqual(expect.arrayContaining(["Mature", "Tessa", "Drago"]));

    expect(bundle.chapters.map((chapter) => chapter.number)).toEqual([1, 2]);
    expect(bundle.chapters[0].url).toBe(`${BASE}/viewstory.php?sid=42&chapter=1`);
  });

  it("falls back to a single chapter when the TOC is empty", async () => {
    const fetchImpl = routedFetch([
      { match: /index=1/, response: () => htmlResponse("<html><body>No chapters</body></html>") },
      { match: /viewstory\.php/, response: () => htmlResponse(STORY_HTML) },
    ]);

    const bundle = await adapter.fetchNovel(new URL(`${BASE}/viewstory.php?sid=42`), { fetch: fetchImpl });
    expect(bundle.chapters).toHaveLength(1);
    expect(bundle.chapters[0].url).toBe(`${BASE}/viewstory.php?sid=42`);
  });

  it("acknowledges age/warning gates once", async () => {
    const calls: string[] = [];
    const fetchImpl = routedFetch(
      [
        { match: /ageconsent=ok/, response: () => htmlResponse(STORY_HTML) },
        { match: /index=1/, response: () => htmlResponse(TOC_HTML) },
        { match: /viewstory\.php/, response: () => htmlResponse(WARNING_HTML) },
      ],
      calls,
    );

    const bundle = await adapter.fetchNovel(new URL(`${BASE}/viewstory.php?sid=42`), { fetch: fetchImpl });

    expect(bundle.metadata.title).toBe("The Forge");
    expect(calls[1]).toContain("ageconsent=ok");
  });

  it("surfaces archive errors without a warning link", async () => {
    const fetchImpl = routedFetch([{ match: /viewstory\.php/, response: () => htmlResponse(ERROR_HTML) }]);

    await expect(adapter.fetchNovel(new URL(`${BASE}/viewstory.php?sid=42`), { fetch: fetchImpl })).rejects.toMatchObject({
      code: "SOURCE_ACCESS_DENIED",
    });
  });

  it("reads chapter text from the printable view", async () => {
    const fetchImpl = routedFetch([{ match: /action=printable/, response: () => htmlResponse(CHAPTER_HTML) }]);

    const chapter = await adapter.fetchChapter(
      { externalId: "42:1", url: `${BASE}/viewstory.php?sid=42&chapter=1`, title: "The Forge", number: 1 },
      { fetch: fetchImpl },
    );

    const text = stripTags(chapter.content);
    expect(text).toContain("forge was hot & loud");
    expect(chapter.content).toContain("<em>hummed</em>");
    expect(text).not.toContain("Chapter 1: The Forge");
  });
});
