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

  it("splits large document sets into sequential batches", async () => {
    let calls = 0;
    const fetchFn = (async (url: string, init: RequestInit) => {
      calls++;
      const { inputs } = JSON.parse(init.body as string);
      return { ok: true, json: async () => inputs.map(() => [0.5]), text: async () => "" };
    }) as unknown as typeof fetch;
    const emb = new HuggingFaceEmbeddings({ ...params, fetchFn, batchSize: 2 });
    const vectors = await emb.embedDocuments(["a", "b", "c", "d", "e"]);
    expect(calls).toBe(3); // 2 + 2 + 1
    expect(vectors).toHaveLength(5);
  });

  it("retries transient failures with backoff and then succeeds", async () => {
    let calls = 0;
    const fetchFn = (async () => {
      calls++;
      if (calls < 3) return { ok: false, status: 504, json: async () => ({}), text: async () => "gateway timeout" };
      return { ok: true, json: async () => [[0.7]], text: async () => "" };
    }) as unknown as typeof fetch;
    const emb = new HuggingFaceEmbeddings({ ...params, fetchFn, sleep: async () => {} });
    expect(await emb.embedQuery("x")).toEqual([0.7]);
    expect(calls).toBe(3);
  });

  it("does not retry non-transient failures", async () => {
    let calls = 0;
    const fetchFn = (async () => {
      calls++;
      return { ok: false, status: 400, json: async () => ({}), text: async () => "bad request" };
    }) as unknown as typeof fetch;
    const emb = new HuggingFaceEmbeddings({ ...params, fetchFn, sleep: async () => {} });
    await expect(emb.embedQuery("x")).rejects.toThrow(/HTTP 400/);
    expect(calls).toBe(1);
  });

  it("gives up after maxRetries on persistent transient failures", async () => {
    let calls = 0;
    const fetchFn = (async () => {
      calls++;
      return { ok: false, status: 503, json: async () => ({}), text: async () => "loading" };
    }) as unknown as typeof fetch;
    const emb = new HuggingFaceEmbeddings({ ...params, fetchFn, maxRetries: 2, sleep: async () => {} });
    await expect(emb.embedQuery("x")).rejects.toThrow(/HTTP 503/);
    expect(calls).toBe(3); // initial + 2 retries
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
      "https://router.huggingface.co/hf-inference/models/sentence-transformers/all-MiniLM-L6-v2",
    );
    expect(seenAuth).toBe("Bearer hf_test");
  });

  it("throws a descriptive error on HTTP failure", async () => {
    const emb = new HuggingFaceEmbeddings({
      ...params,
      fetchFn: fakeFetch({ error: "model loading" }, false, 503),
      sleep: async () => {},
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
