import { promises as fs } from "node:fs";
import path from "node:path";
import { Document } from "@langchain/core/documents";
import type { Embeddings } from "@langchain/core/embeddings";
import { MemoryVectorStore } from "langchain/vectorstores/memory";
import { log } from "../observability.js";

export interface IndexMetadata {
  sourceLabel: string;
  ingestedAt: string;
  fileCount: number;
  chunkCount: number;
  embeddingModel: string;
}

interface PersistedIndex {
  metadata: IndexMetadata;
  vectors: Array<{
    content: string;
    metadata: Record<string, unknown>;
    embedding: number[];
  }>;
}

export interface SearchHit {
  document: Document;
  /** Cosine similarity in [-1, 1]; higher is more similar. */
  score: number;
}

/**
 * In-memory vector store with JSON snapshot persistence. Chosen deliberately
 * for zero-infrastructure local runs; the class hides the store behind a small
 * interface so swapping in pgvector/Qdrant later is a one-file change (see
 * README "productionizing").
 */
export class CodebaseIndex {
  private store: MemoryVectorStore | null = null;
  private metadata: IndexMetadata | null = null;

  constructor(
    private readonly embeddings: Embeddings,
    private readonly persistPath: string,
  ) {}

  get isReady(): boolean {
    return this.store !== null;
  }

  get stats(): IndexMetadata | null {
    return this.metadata;
  }

  async replaceAll(
    documents: Document[],
    sourceLabel: string,
    fileCount: number,
    embeddingModel: string,
  ): Promise<void> {
    this.store = await MemoryVectorStore.fromDocuments(documents, this.embeddings);
    this.metadata = {
      sourceLabel,
      ingestedAt: new Date().toISOString(),
      fileCount,
      chunkCount: documents.length,
      embeddingModel,
    };
    await this.persist();
    log("index_replaced", { sourceLabel, fileCount, chunkCount: documents.length });
  }

  async search(query: string, k: number, minScore: number): Promise<SearchHit[]> {
    if (!this.store) return [];
    const results = await this.store.similaritySearchWithScore(query, k);
    return results
      .map(([document, score]) => ({ document, score }))
      .filter((hit) => hit.score >= minScore);
  }

  async clear(): Promise<void> {
    this.store = null;
    this.metadata = null;
    await fs.rm(this.persistPath, { force: true });
    log("index_cleared");
  }

  /** Load a previously persisted index from disk, if present. */
  async load(expectedEmbeddingModel?: string): Promise<boolean> {
    let raw: string;
    try {
      raw = await fs.readFile(this.persistPath, "utf8");
    } catch {
      return false;
    }
    const persisted = JSON.parse(raw) as PersistedIndex;
    // Embedding vectors are only comparable within the same model: refuse to
    // load an index built with a different one (e.g. after switching providers).
    if (
      expectedEmbeddingModel &&
      persisted.metadata.embeddingModel !== expectedEmbeddingModel
    ) {
      log("index_model_mismatch", {
        indexedWith: persisted.metadata.embeddingModel,
        currentModel: expectedEmbeddingModel,
        action: "ignoring persisted index; re-ingest to rebuild",
      });
      return false;
    }
    const docs = persisted.vectors.map(
      (v) => new Document({ pageContent: v.content, metadata: v.metadata }),
    );
    const embeddings = persisted.vectors.map((v) => v.embedding);
    this.store = new MemoryVectorStore(this.embeddings);
    await this.store.addVectors(embeddings, docs);
    this.metadata = persisted.metadata;
    log("index_loaded", { chunkCount: docs.length, source: persisted.metadata.sourceLabel });
    return true;
  }

  private async persist(): Promise<void> {
    if (!this.store || !this.metadata) return;
    const vectors = this.store.memoryVectors.map((v) => ({
      content: v.content,
      metadata: v.metadata,
      embedding: v.embedding,
    }));
    const payload: PersistedIndex = { metadata: this.metadata, vectors };
    await fs.mkdir(path.dirname(this.persistPath), { recursive: true });
    await fs.writeFile(this.persistPath, JSON.stringify(payload));
  }
}
