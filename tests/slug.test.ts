import { describe, expect, it } from "vitest";
import { slugify, randomSlugSuffix, withUniqueSuffix } from "@/lib/slug";

describe("slugify", () => {
  it("lowercases and hyphenates titles", () => {
    expect(slugify("The Ashen Crown")).toBe("the-ashen-crown");
  });

  it("strips punctuation and accents", () => {
    expect(slugify("Café's Lament!")).toBe("cafes-lament");
    expect(slugify("Iron Petals — of the Court")).toBe("iron-petals-of-the-court");
  });

  it("never returns an empty slug", () => {
    expect(slugify("!!!")).toBe("untitled");
    expect(slugify("   ")).toBe("untitled");
  });

  it("caps the length", () => {
    expect(slugify("a".repeat(300)).length).toBeLessThanOrEqual(80);
  });
});

describe("unique suffixes", () => {
  it("appends suffixes", () => {
    expect(withUniqueSuffix("my-novel", "x7k2")).toBe("my-novel-x7k2");
  });

  it("generates url-safe suffixes", () => {
    const suffix = randomSlugSuffix(6);
    expect(suffix).toMatch(/^[a-z0-9]{1,6}$/);
  });
});
