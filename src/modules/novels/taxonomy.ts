/**
 * Default genre/tag taxonomy.
 *
 * Shared by the database seed and the first-run catalog bootstrap so both
 * produce the same taxonomy.
 */

export type SeedGenre = { name: string; description: string; color: string };

export const GENRES: SeedGenre[] = [
  { name: "Fantasy", description: "Epic worlds, magic systems and chosen heroes.", color: "#9B7BFF" },
  { name: "Romance", description: "Slow burns, grand gestures and everything between.", color: "#F472B6" },
  { name: "Science Fiction", description: "Future tech, distant colonies and first contact.", color: "#60A5FA" },
  { name: "Mystery", description: "Clues, suspects and locked rooms.", color: "#E5B86B" },
  { name: "Horror", description: "Dread that follows you off the page.", color: "#F87171" },
  { name: "Cultivation", description: "Ascension, tribulations and the dao.", color: "#34D399" },
  { name: "Adventure", description: "Journeys, expeditions and the unknown.", color: "#FBBF24" },
  { name: "Historical", description: "Yesterday's world, retold.", color: "#A16207" },
  { name: "Slice of Life", description: "Quiet days and small victories.", color: "#4ADE80" },
  { name: "Thriller", description: "Ticking clocks and impossible choices.", color: "#FB923C" },
  { name: "Comedy", description: "Absurdity, banter and bad plans.", color: "#22D3EE" },
  { name: "Young Adult", description: "First chances, last chances, growing up.", color: "#C084FC" },
];

export const TAGS: string[] = [
  "slow-burn", "anti-hero", "found-family", "time-loop", "dragons", "academy",
  "revenge", "court-intrigue", "space-opera", "cozy", "villain-protagonist",
  "epic-battle", "mystery", "dystopia", "mythology", "war", "healing", "political",
  "quest", "coming-of-age",
];
