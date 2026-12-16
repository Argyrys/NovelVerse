import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

/**
 * `enforceRateLimit` returns a Promise since Phase 9. TypeScript cannot flag
 * a missing `await` here (`Promise<void>` is assignable to `void`), so this
 * suite scans the source and fails on any un-awaited call — a forgotten
 * `await` would silently disable that route's rate limit.
 */

const ROOTS = ["src", "workers", "scripts"];

function walk(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

describe("rate limit call-site coverage", () => {
  it("awaits every enforceRateLimit call", () => {
    const offenders: string[] = [];
    let total = 0;

    for (const root of ROOTS) {
      for (const file of walk(root)) {
        const lines = fs.readFileSync(file, "utf8").split("\n");
        lines.forEach((line, index) => {
          if (!line.includes("enforceRateLimit(")) return;
          if (line.trimStart().startsWith("import")) return;
          if (line.includes("export async function enforceRateLimit")) return;

          if (line.includes("await enforceRateLimit(")) {
            total++;
            return;
          }
          offenders.push(`${file}:${index + 1}: ${line.trim()}`);
        });
      }
    }

    expect(offenders, `Un-awaited enforceRateLimit call(s):\n${offenders.join("\n")}`).toEqual([]);
    // Sanity: the scan must actually find call sites (guards against a
    // broken walk silently passing with zero matches).
    expect(total).toBeGreaterThan(40);
  });
});
