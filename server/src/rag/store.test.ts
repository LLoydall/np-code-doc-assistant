import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Document } from "@langchain/core/documents";
import { FakeEmbeddings } from "@langchain/core/utils/testing";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { CodebaseIndex } from "./store.js";

describe("CodebaseIndex", () => {
  let dir: string;
  let persistPath: string;

  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), "cda-store-test-"));
    persistPath = path.join(dir, "index.json");
  });

  afterAll(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  const docs = [
    new Document({ pageContent: "File: a.ts\n\nconst a = 1;", metadata: { source: "a.ts" } }),
    new Document({ pageContent: "File: b.ts\n\nconst b = 2;", metadata: { source: "b.ts" } }),
  ];

  it("starts empty and reports not-ready", async () => {
    const index = new CodebaseIndex(new FakeEmbeddings(), persistPath);
    expect(index.isReady).toBe(false);
    expect(await index.search("anything", 4, 0)).toEqual([]);
  });

  it("indexes, searches, persists and reloads", async () => {
    const index = new CodebaseIndex(new FakeEmbeddings(), persistPath);
    await index.replaceAll(docs, "local:/repo", 2, "fake-model");
    expect(index.isReady).toBe(true);
    expect(index.stats).toMatchObject({ sourceLabel: "local:/repo", fileCount: 2, chunkCount: 2 });

    const hits = await index.search("query", 2, 0);
    expect(hits).toHaveLength(2);
    expect(hits[0].document.metadata.source).toBeDefined();

    // A fresh instance pointed at the same path restores the index.
    const restored = new CodebaseIndex(new FakeEmbeddings(), persistPath);
    expect(await restored.load()).toBe(true);
    expect(restored.isReady).toBe(true);
    expect(restored.stats?.chunkCount).toBe(2);
    const restoredHits = await restored.search("query", 2, 0);
    expect(restoredHits).toHaveLength(2);
  });

  it("clear removes the store and the persisted snapshot", async () => {
    const index = new CodebaseIndex(new FakeEmbeddings(), persistPath);
    await index.load();
    await index.clear();
    expect(index.isReady).toBe(false);
    await expect(fs.access(persistPath)).rejects.toThrow();
  });

  it("refuses to load an index built with a different embedding model", async () => {
    const index = new CodebaseIndex(new FakeEmbeddings(), persistPath);
    await index.replaceAll(docs, "local:/repo", 2, "fake-model");

    const wrongModel = new CodebaseIndex(new FakeEmbeddings(), persistPath);
    expect(await wrongModel.load("some-other-model")).toBe(false);
    expect(wrongModel.isReady).toBe(false);

    const rightModel = new CodebaseIndex(new FakeEmbeddings(), persistPath);
    expect(await rightModel.load("fake-model")).toBe(true);
    expect(rightModel.isReady).toBe(true);
    await index.clear();
  });

  it("load returns false when no snapshot exists", async () => {
    const index = new CodebaseIndex(new FakeEmbeddings(), path.join(dir, "missing.json"));
    expect(await index.load()).toBe(false);
  });
});
