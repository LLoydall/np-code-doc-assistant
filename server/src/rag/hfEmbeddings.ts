import { Embeddings } from "@langchain/core/embeddings";
import { log } from "../observability.js";

export interface HuggingFaceEmbeddingsParams {
  apiKey: string;
  model: string;
  /** Router root, e.g. "https://router.huggingface.co". */
  baseUrl: string;
  /** Texts per request; the router 504s on very large single POSTs. */
  batchSize?: number;
  /** Extra attempts after the first for transient (429/5xx) failures. */
  maxRetries?: number;
  /** Injectable for tests. */
  fetchFn?: typeof fetch;
  /** Injectable for tests (defaults to real timers). */
  sleep?: (ms: number) => Promise<void>;
}

const DEFAULT_BATCH_SIZE = 64;
const DEFAULT_MAX_RETRIES = 4;

/** Cold starts and rate limits show up as 5xx/429 and are worth retrying. */
function isTransient(status: number): boolean {
  return status === 429 || status >= 500;
}

/**
 * Embeddings via the HuggingFace Inference router's feature-extraction task.
 * Implemented directly over fetch instead of pulling in @langchain/community:
 * the integration is one POST, and the community package's peer ranges
 * conflict with the rest of this dependency tree.
 *
 * NB: the /models/ path is the supported form on the router; the older
 * /pipeline/feature-extraction/ form returns "Model not supported by provider
 * hf-inference" even for models that are live.
 */
export class HuggingFaceEmbeddings extends Embeddings {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly baseUrl: string;
  private readonly batchSize: number;
  private readonly maxRetries: number;
  private readonly fetchFn: typeof fetch;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(params: HuggingFaceEmbeddingsParams) {
    super({});
    this.apiKey = params.apiKey;
    this.model = params.model;
    this.baseUrl = params.baseUrl.replace(/\/+$/, "");
    this.batchSize = params.batchSize ?? DEFAULT_BATCH_SIZE;
    this.maxRetries = params.maxRetries ?? DEFAULT_MAX_RETRIES;
    this.fetchFn = params.fetchFn ?? fetch;
    this.sleep = params.sleep ?? ((ms) => new Promise((r) => setTimeout(r, ms)));
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    // Sequential batches: bounds request size without hammering the provider
    // (parallel batches would just invite 429s).
    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += this.batchSize) {
      vectors.push(...(await this.embedBatch(texts.slice(i, i + this.batchSize))));
    }
    return vectors;
  }

  async embedQuery(text: string): Promise<number[]> {
    const [vector] = await this.embedBatch([text]);
    return vector;
  }

  private async embedBatch(texts: string[]): Promise<number[][]> {
    const url = `${this.baseUrl}/hf-inference/models/${this.model}`;
    let lastError: Error = new Error("unreachable");
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const res = await this.fetchFn(url, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ inputs: texts }),
      });
      if (res.ok) {
        return normalizeVectors(await res.json(), texts.length);
      }
      const detail = await res.text().catch(() => "");
      lastError = new Error(
        `HuggingFace embeddings request failed for model "${this.model}": HTTP ${res.status} ${detail.slice(0, 300)}`,
      );
      if (!isTransient(res.status) || attempt === this.maxRetries) break;
      const delayMs = Math.min(1_000 * 2 ** attempt, 10_000);
      log("hf_embed_retry", { model: this.model, status: res.status, attempt: attempt + 1, delayMs });
      await this.sleep(delayMs);
    }
    throw lastError;
  }
}

/**
 * The endpoint returns number[][] for a batch and (depending on the model)
 * number[] for a single input. Normalise both to number[][].
 */
export function normalizeVectors(data: unknown, expected: number): number[][] {
  if (!Array.isArray(data) || data.length === 0) {
    throw new Error("Unexpected HuggingFace embeddings response shape");
  }
  if (typeof data[0] === "number") {
    if (expected !== 1) {
      throw new Error(
        `HuggingFace returned a single vector for ${expected} inputs; embed one text at a time or fix the model`,
      );
    }
    return [data as number[]];
  }
  const vectors = data as number[][];
  if (vectors.length !== expected || !vectors.every((v) => Array.isArray(v))) {
    throw new Error("Unexpected HuggingFace embeddings response shape");
  }
  return vectors;
}
