import { Embeddings } from "@langchain/core/embeddings";

export interface HuggingFaceEmbeddingsParams {
  apiKey: string;
  model: string;
  /** Router root, e.g. "https://router.huggingface.co". */
  baseUrl: string;
  /** Injectable for tests. */
  fetchFn?: typeof fetch;
}

/**
 * Embeddings via the HuggingFace Inference router's feature-extraction
 * pipeline. Implemented directly over fetch instead of pulling in
 * @langchain/community: the integration is one POST, and the community
 * package's peer ranges conflict with the rest of this dependency tree.
 */
export class HuggingFaceEmbeddings extends Embeddings {
  private readonly apiKey: string;
  private readonly model: string;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;

  constructor(params: HuggingFaceEmbeddingsParams) {
    super({});
    this.apiKey = params.apiKey;
    this.model = params.model;
    this.baseUrl = params.baseUrl.replace(/\/+$/, "");
    this.fetchFn = params.fetchFn ?? fetch;
  }

  async embedDocuments(texts: string[]): Promise<number[][]> {
    // The pipeline endpoint handles batches natively.
    return this.embed(texts);
  }

  async embedQuery(text: string): Promise<number[]> {
    const [vector] = await this.embed([text]);
    return vector;
  }

  private async embed(texts: string[]): Promise<number[][]> {
    const url = `${this.baseUrl}/hf-inference/pipeline/feature-extraction/${this.model}`;
    const res = await this.fetchFn(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ inputs: texts }),
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      throw new Error(
        `HuggingFace embeddings request failed for model "${this.model}": HTTP ${res.status} ${detail.slice(0, 300)}`,
      );
    }
    const data: unknown = await res.json();
    return normalizeVectors(data, texts.length);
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
