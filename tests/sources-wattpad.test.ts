import { describe, expect, it } from "vitest";
import { createWattpadAdapter } from "@/integrations/sources/adapters/wattpad";
import type { FetchLike } from "@/integrations/sources/types";
import { stripTags } from "@/integrations/sources/html";

const BASE = "https://wp.example";

const STORY = {
  id: 123456,
  title: "The Forge",
  description: "A blacksmith &amp; a dragon rewrite fate.",
  language: { id: 1, name: "English" },
  user: { name: "quietauthor", fullname: "Quiet Author" },
  cover: "https://img.wattpad.com/cover.jpg",
  completed: true,
  mature: false,
  tags: ["fantasy", "fanfiction"],
  categories: ["Fanfiction", "Fantasy"],
  parts: [
    { id: 2001, title: "The Forge", url: `${BASE}/2001-the-forge` },
    { id: 2002, title: "Embers", url: `${BASE}/2002-embers` },
  ],
};

const CHAPTER_HTML = `<html><body>
<div class="page highlighter first-page" id="sp2001-pg1">
  <div class="panel panel-reading" dir="ltr">
    <pre><div class="trinityAudioPlaceholder"></div>
      <p data-p-id="a">The forge was hot &amp; loud.</p>
      <p data-p-id="b">The dragon <em>hummed</em>.</p>
    </pre>
  </div>
</div>
<div class="page highlighter" id="sp2001-pg2">
  <div class="panel panel-reading" dir="ltr">
    <pre><p data-p-id="c">Second page of text.</p></pre>
  </div>
</div>
</body></html>`;

function jsonResponse(data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function htmlResponse(html: string): Response {
  return new Response(html, { status: 200, headers: { "content-type": "text/html" } });
}

function routedFetch(routes: Array<{ match: RegExp; response: () => Response }>, calls: string[] = []): FetchLike {
  return async (url) => {
    calls.push(url);
    const route = routes.find((candidate) => candidate.match.test(url));
    if (!route) throw new Error(`Unexpected fetch: ${url}`);
    return route.response();
  };
}

describe("Wattpad adapter", () => {
  const adapter = createWattpadAdapter({ baseUrl: BASE });

  it("supports story and chapter URLs on the configured host", () => {
    expect(adapter.supports(new URL(`${BASE}/story/123456-the-forge`))).toBe(true);
    expect(adapter.supports(new URL(`${BASE}/2001-the-forge`))).toBe(true);
    expect(adapter.supports(new URL(`${BASE}/user/quietauthor`))).toBe(false);
    expect(adapter.supports(new URL("https://other.example/story/123456"))).toBe(false);
  });

  it("canonicalizes story URLs and rejects chapter URLs in sync helpers", () => {
    expect(adapter.canonicalNovelUrl(new URL(`${BASE}/story/123456-the-forge`)).toString()).toBe(
      `${BASE}/story/123456`,
    );
    expect(adapter.externalIdFromUrl(new URL(`${BASE}/story/123456`))).toBe("123456");
    expect(() => adapter.externalIdFromUrl(new URL(`${BASE}/2001-the-forge`))).toThrow();
  });

  it("maps story metadata and the part index to chapters", async () => {
    const fetchImpl = routedFetch([{ match: /\/api\/v3\/stories\//, response: () => jsonResponse(STORY) }]);

    const bundle = await adapter.fetchNovel(new URL(`${BASE}/story/123456-the-forge`), { fetch: fetchImpl });

    expect(bundle.metadata).toMatchObject({
      externalId: "123456",
      title: "The Forge",
      author: "Quiet Author",
      status: "Completed",
      language: "en",
      coverUrl: "https://img.wattpad.com/cover.jpg",
      url: `${BASE}/story/123456`,
    });
    expect(bundle.metadata.synopsis).toContain("blacksmith & a dragon");
    expect(bundle.metadata.tags).toEqual(expect.arrayContaining(["Fanfiction", "Fantasy", "fanfiction"]));

    expect(bundle.chapters.map((chapter) => chapter.title)).toEqual(["The Forge", "Embers"]);
    expect(bundle.chapters[0].url).toBe(`${BASE}/2001-the-forge`);
  });

  it("resolves a chapter URL to its story through the parts API", async () => {
    const fetchImpl = routedFetch([
      { match: /\/v4\/parts\//, response: () => jsonResponse({ group: { id: 123456 } }) },
      { match: /\/api\/v3\/stories\//, response: () => jsonResponse(STORY) },
    ]);

    const bundle = await adapter.fetchNovel(new URL(`${BASE}/2001-the-forge`), { fetch: fetchImpl });
    expect(bundle.metadata.title).toBe("The Forge");
    expect(bundle.chapters).toHaveLength(2);
  });

  it("concatenates every reading panel of a chapter", async () => {
    const fetchImpl = routedFetch([{ match: /2001-the-forge/, response: () => htmlResponse(CHAPTER_HTML) }]);

    const chapter = await adapter.fetchChapter(
      { externalId: "123456:2001", url: `${BASE}/2001-the-forge`, title: "The Forge", number: 1 },
      { fetch: fetchImpl },
    );

    const text = stripTags(chapter.content);
    expect(text).toContain("forge was hot & loud");
    expect(text).toContain("Second page of text");
    expect(chapter.content).toContain("<em>hummed</em>");
  });

  it("rejects stories without readable parts", async () => {
    const fetchImpl = routedFetch([
      { match: /\/api\/v3\/stories\//, response: () => jsonResponse({ ...STORY, parts: [] }) },
    ]);

    await expect(
      adapter.fetchNovel(new URL(`${BASE}/story/123456`), { fetch: fetchImpl }),
    ).rejects.toMatchObject({ httpStatus: 404, code: "SOURCE_NOT_FOUND" });
  });
});
