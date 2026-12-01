import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const HEADER = "// Copy of @k9o-ext/bridge-shared 1.2.3 at b7f579e (one source). Do not edit here.";
const SHARED_DIR = join(import.meta.dir, "..", "src", "shared");
const files = readdirSync(SHARED_DIR).filter((f) => f.endsWith(".ts"));

describe("src/shared copies", () => {
  test("the directory holds copied modules", () => {
    expect(files.filter((f) => f !== "index.ts").length).toBeGreaterThan(0);
  });

  test("every copied file starts with the copy header", () => {
    for (const f of files.filter((n) => n !== "index.ts")) {
      const first = readFileSync(join(SHARED_DIR, f), "utf8").split("\n")[0];
      expect({ f, first }).toEqual({ f, first: HEADER });
    }
  });

  test("no file in src/shared imports @k9o-ext/bridge-shared", () => {
    for (const f of files) {
      const body = readFileSync(join(SHARED_DIR, f), "utf8");
      const imports = body.match(/(?:from|import)\s*\(?\s*["']@k9o-ext\/bridge-shared["']/g);
      expect({ f, imports }).toEqual({ f, imports: null });
    }
  });
});
