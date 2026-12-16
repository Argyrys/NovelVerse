import { describe, expect, it } from "vitest";
import {
  countWords,
  matchGenres,
  pickTextUrl,
  plainTextToHtml,
  splitIntoChapters,
  stripGutenbergBoilerplate,
} from "@/modules/imports/gutendex-text";

describe("Gutendex text helpers", () => {
  it("strips the Project Gutenberg header and footer", () => {
    const text = [
      "Some header",
      "*** START OF THE PROJECT GUTENBERG EBOOK THE FORGE ***",
      "Chapter 1",
      "Hello",
      "*** END OF THE PROJECT GUTENBERG EBOOK THE FORGE ***",
      "Footer",
    ].join("\n");

    expect(stripGutenbergBoilerplate(text)).toBe("Chapter 1\nHello");
    expect(stripGutenbergBoilerplate("plain text")).toBe("plain text");
  });

  it("splits on chapter headings and respects the cap", () => {
    const text = ["Preamble", "Chapter 1", "A".repeat(300), "Chapter 2", "B".repeat(300)].join("\n");

    expect(splitIntoChapters(text, 10).map((chapter) => chapter.title)).toEqual([
      "Chapter 1",
      "Chapter 2",
    ]);
    expect(splitIntoChapters(text, 1)).toHaveLength(1);
  });

  it("falls back to size-based chunks without headings", () => {
    const chunks = splitIntoChapters("word ".repeat(6000), 5);
    expect(chunks.length).toBeGreaterThan(0);
    expect(chunks[0].title).toBe("Part 1");
  });

  it("converts plain text to escaped paragraph HTML", () => {
    expect(plainTextToHtml("a < b\n\nsecond")).toBe("<p>a &lt; b</p>\n<p>second</p>");
  });

  it("counts words across lines", () => {
    expect(countWords("one two\nthree")).toBe(3);
    expect(countWords("   ")).toBe(0);
  });

  it("prefers non-zip plain-text formats", () => {
    expect(
      pickTextUrl({
        "text/plain; charset=utf-8": "https://example.test/a.txt",
        "text/plain; charset=us-ascii": "https://example.test/b.zip",
      }),
    ).toBe("https://example.test/a.txt");
    expect(pickTextUrl({ "text/plain; charset=us-ascii": "https://example.test/b.zip" })).toBeNull();
    expect(pickTextUrl(undefined)).toBeNull();
  });

  it("matches genres on whole tokens and keeps the rest as tags", () => {
    const known = [
      { id: "g-fantasy", slug: "fantasy" },
      { id: "g-scifi", slug: "science-fiction" },
      { id: "g-comedy", slug: "comedy" },
    ];

    const result = matchGenres(
      ["Fantasy fiction", "Science Fiction, American", "tragicomedy", "Slow Burn", "fantasy"],
      known,
    );

    expect(result.genreIds).toEqual(["g-fantasy", "g-scifi"]);
    expect(result.tags).toEqual(["tragicomedy", "Slow Burn"]);
  });
});
