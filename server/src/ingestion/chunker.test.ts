import { describe, expect, it } from "vitest";
import { chunkFiles } from "./chunker.js";
import type { CodeFile } from "./loader.js";

function makeFile(path: string, content: string): CodeFile {
  return { path, content, language: { language: "typescript", splitter: "ts" } };
}

describe("chunkFiles", () => {
  it("produces a single chunk for a small file, prefixed with its path", async () => {
    const docs = await chunkFiles([makeFile("src/a.ts", "export const a = 1;\n")]);
    expect(docs).toHaveLength(1);
    expect(docs[0].pageContent).toContain("File: src/a.ts");
    expect(docs[0].pageContent).toContain("export const a = 1;");
    expect(docs[0].metadata).toMatchObject({ source: "src/a.ts", language: "typescript", chunkIndex: 0 });
  });

  it("splits large files into multiple ordered chunks", async () => {
    const big = Array.from({ length: 200 }, (_, i) => `export function fn${i}() { return ${i}; }`).join("\n");
    const docs = await chunkFiles([makeFile("src/big.ts", big)]);
    expect(docs.length).toBeGreaterThan(1);
    expect(docs.map((d) => d.metadata.chunkIndex)).toEqual(docs.map((_, i) => i));
    // Every chunk carries provenance.
    for (const doc of docs) {
      expect(doc.pageContent.startsWith("File: src/big.ts")).toBe(true);
    }
  });

  it("handles multiple files independently", async () => {
    const docs = await chunkFiles([
      makeFile("a.ts", "export const a = 1;"),
      makeFile("b.ts", "export const b = 2;"),
    ]);
    expect(docs).toHaveLength(2);
    expect(new Set(docs.map((d) => d.metadata.source))).toEqual(new Set(["a.ts", "b.ts"]));
  });
});
