import { describe, expect, it } from "vitest";
import { HuggingFaceEmbeddings, normalizeVectors } from "./hfEmbeddings.js";

function fakeFetch(body: unknown, ok = true, status = 200): typeof fetch {
  return (async () => ({
    ok,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  })) as unknown as typeof fetch;
}

const params = {
  apiKey: "hf_test",
  model: "sentence-transformers/all-MiniLM-L6-v2",
  baseUrl: "https://router.huggingface.co",
};

describe("HuggingFaceEmbeddings", () => {
  it("embeds a batch of documents", async () => {
    const emb = new HuggingFaceEmbeddings({
      ...params,
      fetchFn: fakeFetch([
        [0.1, 0.2],
        [0.3, 0.4],
      ]),
    });
    const vectors = await emb.embedDocuments(["a", "b"]);
    expect(vectors).toEqual([
      [0.1, 0.2],
      [0.3, 0.4],
    ]);
  });

  it("embeds a single query, unwrapping a flat vector response", async () => {
    const emb = new HuggingFaceEmbeddings({ ...params, fetchFn: fakeFetch([0.1, 0.2, 0.3]) });
    expect(await emb.embedQuery("hello")).toEqual([0.1, 0.2, 0.3]);
  });

  it("hits the feature-extraction pipeline with the bearer token", async () => {
    let seenUrl = "";
    let seenAuth = "";
    const fetchFn = (async (url: string, init: RequestInit) => {
      seenUrl = url;
      seenAuth = (init.headers as Record<string, string>).Authorization;
      return { ok: true, json: async () => [[0.1]], text: async () => "" };
    }) as unknown as typeof fetch;
    const emb = new HuggingFaceEmbeddings({ ...params, fetchFn });
    await emb.embedQuery("x");
    expect(seenUrl).toBe(
      "https://router.huggingface.co/hf-inference/pipeline/feature-extraction/sentence-transformers/all-MiniLM-L6-v2",
    );
    expect(seenAuth).toBe("Bearer hf_test");
  });

  it("throws a descriptive error on HTTP failure", async () => {
    const emb = new HuggingFaceEmbeddings({
      ...params,
      fetchFn: fakeFetch({ error: "model loading" }, false, 503),
    });
    await expect(emb.embedQuery("x")).rejects.toThrow(/HTTP 503/);
  });
});

describe("normalizeVectors", () => {
  it("accepts a batch matrix", () => {
    expect(normalizeVectors([[1], [2]], 2)).toEqual([[1], [2]]);
  });

  it("wraps a flat single vector", () => {
    expect(normalizeVectors([1, 2], 1)).toEqual([[1, 2]]);
  });

  it("rejects mismatched shapes", () => {
    expect(() => normalizeVectors([1, 2], 3)).toThrow();
    expect(() => normalizeVectors([], 1)).toThrow();
    expect(() => normalizeVectors("nope", 1)).toThrow();
    expect(() => normalizeVectors([[1]], 2)).toThrow();
  });
});
