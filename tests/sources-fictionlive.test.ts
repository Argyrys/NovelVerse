import { describe, expect, it } from "vitest";
import { createFictionLiveAdapter } from "@/integrations/sources/adapters/fictionlive";
import type { FetchLike } from "@/integrations/sources/types";
import { stripTags } from "@/integrations/sources/html";

const BASE = "https://fl.example";

const NODE = {
  _id: "story123abc",
  t: "The Forge",
  d: "A blacksmith &amp; a dragon rewrite fate.",
  ta: ["Fantasy", "Slow Burn"],
  u: [{ _id: "u1", n: "quietauthor" }],
  i: ["https://cdn.example/cover.png"],
  bm: [
    { id: "c1", title: "The Forge", ct: 1000 },
    { id: "c2", title: "Embers", ct: 2000 },
  ],
  ct: 500,
  cht: 3000,
  storyStatus: "finished",
  contentRating: "mature",
  lang: "en",
};

const CHUNKS = [
  { nt: "chapter", b: "<p>Hello <em>world</em>.</p>", ct: 1000 },
  { nt: "readerPost", b: "<p>Great chapter!</p>", ct: 1100 },
  { nt: "choice", b: "<p>What next?</p>", ct: 1200 },
  { nt: "chapter", b: "<p>Appendix text</p>", t: "#special-appendix", ct: 1300 },
];

function jsonResponse(data: unknown): Response {
  return new Response(JSON.stringify(data), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function routedFetch(routes: Array<{ match: RegExp; response: () => Response }>, calls: string[] = []): FetchLike {
  return async (url) => {
    calls.push(url);
    const route = routes.find((candidate) => candidate.match.test(url));
    if (!route) throw new Error(`Unexpected fetch: ${url}`);
    return route.response();
  };
}

describe("Fiction.live adapter", () => {
  const adapter = createFictionLiveAdapter({ baseUrl: BASE });

  it("supports story URLs on the configured host only", () => {
    expect(adapter.supports(new URL(`${BASE}/stories/My-Slug/story123abc/home`))).toBe(true);
    expect(adapter.supports(new URL(`${BASE}/Sci-fi/My-Slug/story123abc/`))).toBe(true);
    expect(adapter.supports(new URL(`${BASE}/search`))).toBe(false);
    expect(adapter.supports(new URL("https://other.example/stories/My-Slug/story123abc/home"))).toBe(false);
  });

  it("parses the id and canonical story URL", () => {
    expect(adapter.externalIdFromUrl(new URL(`${BASE}/stories/My-Slug/story123abc/home`))).toBe("story123abc");
    expect(adapter.canonicalNovelUrl(new URL(`${BASE}/Sci-fi/My-Slug/story123abc/`)).toString()).toBe(
      `${BASE}/stories/My-Slug/story123abc`,
    );
  });

  it("maps story metadata and chapter chunk ranges", async () => {
    const fetchImpl = routedFetch([{ match: /\/api\/node\//, response: () => jsonResponse(NODE) }]);

    const bundle = await adapter.fetchNovel(new URL(`${BASE}/stories/My-Slug/story123abc/home`), {
      fetch: fetchImpl,
    });

    expect(bundle.metadata).toMatchObject({
      externalId: "story123abc",
      title: "The Forge",
      author: "quietauthor",
      status: "Completed",
      language: "en",
      coverUrl: "https://cdn.example/cover.png",
    });
    expect(bundle.metadata.synopsis).toContain("blacksmith & a dragon");
    expect(bundle.metadata.tags).toEqual(expect.arrayContaining(["Fantasy", "Slow Burn", "mature"]));

    expect(bundle.chapters).toHaveLength(2);
    expect(bundle.chapters[0]).toMatchObject({
      title: "The Forge",
      number: 1,
      url: `${BASE}/api/anonkun/chapters/story123abc/1000/1999/`,
    });
    expect(bundle.chapters[1].url).toBe(`${BASE}/api/anonkun/chapters/story123abc/2000/3001/`);
  });

  it("falls back to one chapter for stories without bookmarks", async () => {
    const fetchImpl = routedFetch([
      { match: /\/api\/node\//, response: () => jsonResponse({ ...NODE, bm: [], ct: 500, cht: 800 }) },
    ]);

    const bundle = await adapter.fetchNovel(new URL(`${BASE}/stories/My-Slug/story123abc`), { fetch: fetchImpl });
    expect(bundle.chapters).toHaveLength(1);
    expect(bundle.chapters[0].url).toBe(`${BASE}/api/anonkun/chapters/story123abc/500/801/`);
  });

  it("keeps story chunks and drops reader posts and appendices", async () => {
    const fetchImpl = routedFetch([{ match: /\/api\/anonkun\/chapters\//, response: () => jsonResponse(CHUNKS) }]);

    const chapter = await adapter.fetchChapter(
      {
        externalId: "story123abc:c1",
        url: `${BASE}/api/anonkun/chapters/story123abc/1000/1999/`,
        title: "The Forge",
        number: 1,
      },
      { fetch: fetchImpl },
    );

    const text = stripTags(chapter.content);
    expect(text).toContain("Hello world");
    expect(chapter.content).toContain("<em>world</em>");
    expect(text).toContain("What next?");
    expect(text).not.toContain("Great chapter!");
    expect(text).not.toContain("Appendix text");
  });

  it("reports missing stories as 404", async () => {
    const fetchImpl = routedFetch([{ match: /\/api\/node\//, response: () => new Response("", { status: 200 }) }]);

    await expect(
      adapter.fetchNovel(new URL(`${BASE}/stories/My-Slug/story123abc`), { fetch: fetchImpl }),
    ).rejects.toMatchObject({ httpStatus: 404, code: "SOURCE_NOT_FOUND" });
  });
});
