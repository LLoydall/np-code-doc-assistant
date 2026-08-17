import path from "node:path";
import { ChatOpenAI, OpenAIEmbeddings } from "@langchain/openai";
import { config } from "./config.js";
import { log } from "./observability.js";
import { chunkFiles } from "./ingestion/chunker.js";
import { loadGitHubRepo, loadLocalDirectory, type LoadedSource } from "./ingestion/loader.js";
import { CodebaseIndex } from "./rag/store.js";
import { buildChatGraph, runChat, toChatHistory, type ChatGraph, type ChatResult } from "./rag/graph.js";

export type IngestSource =
  | { type: "local"; path: string }
  | { type: "github"; url: string };

function requireApiKey(): string {
  if (!config.OPENAI_API_KEY) {
    throw new Error(
      "OPENAI_API_KEY is not configured. Set it in the server environment to enable ingestion and chat.",
    );
  }
  return config.OPENAI_API_KEY;
}

/**
 * Application service: owns the singleton index, chat graph, and ingestion
 * pipeline. A class (not module state) so tests can instantiate it with fakes.
 */
export class AssistantService {
  private index: CodebaseIndex | null = null;
  private graph: ChatGraph | null = null;
  private ingestInFlight: Promise<unknown> | null = null;

  private ensureIndex(): CodebaseIndex {
    if (!this.index) {
      const apiKey = requireApiKey();
      const embeddings = new OpenAIEmbeddings({
        apiKey,
        model: config.EMBEDDING_MODEL,
        configuration: config.OPENAI_BASE_URL ? { baseURL: config.OPENAI_BASE_URL } : undefined,
      });
      this.index = new CodebaseIndex(embeddings, path.join(config.DATA_DIR, "index.json"));
    }
    return this.index;
  }

  private ensureGraph(): ChatGraph {
    if (!this.graph) {
      const apiKey = requireApiKey();
      const model = new ChatOpenAI({
        apiKey,
        model: config.CHAT_MODEL,
        temperature: 0,
        configuration: config.OPENAI_BASE_URL ? { baseURL: config.OPENAI_BASE_URL } : undefined,
      });
      this.graph = buildChatGraph({ index: this.ensureIndex(), model });
    }
    return this.graph;
  }

  /** Restore a persisted index on boot so restarts don't require re-ingestion. */
  async init(): Promise<void> {
    if (!config.OPENAI_API_KEY) {
      log("init_no_api_key", { hint: "ingest/chat will return 503 until configured" });
      return;
    }
    await this.ensureIndex().load();
  }

  status() {
    const stats = this.index?.stats ?? null;
    return {
      ready: Boolean(stats),
      index: stats,
      models: { chat: config.CHAT_MODEL, embeddings: config.EMBEDDING_MODEL },
      retrieval: { topK: config.TOP_K, scoreThreshold: config.SCORE_THRESHOLD },
    };
  }

  async ingest(source: IngestSource) {
    // Single-flight ingestion: replacing the index while another ingest runs
    // would interleave embeddings calls and waste quota.
    if (this.ingestInFlight) {
      throw new Error("An ingestion is already in progress. Try again when it finishes.");
    }
    const job = this.doIngest(source).finally(() => {
      this.ingestInFlight = null;
    });
    this.ingestInFlight = job;
    return job;
  }

  private async doIngest(source: IngestSource) {
    const started = Date.now();
    let loaded: LoadedSource;
    if (source.type === "local") {
      loaded = await loadLocalDirectory(source.path);
    } else {
      loaded = await loadGitHubRepo(source.url);
    }
    log("ingest_loaded", { source: loaded.label, files: loaded.files.length });
    if (loaded.files.length === 0) {
      throw new Error(`No indexable source files found in ${loaded.label}`);
    }

    const documents = await chunkFiles(loaded.files);
    log("ingest_chunked", { source: loaded.label, chunks: documents.length });

    await this.ensureIndex().replaceAll(
      documents,
      loaded.label,
      loaded.files.length,
      config.EMBEDDING_MODEL,
    );
    const durationMs = Date.now() - started;
    log("ingest_done", { source: loaded.label, durationMs });
    return {
      source: loaded.label,
      fileCount: loaded.files.length,
      chunkCount: documents.length,
      durationMs,
    };
  }

  async chat(question: string, history?: Array<{ role: string; content: string }>): Promise<ChatResult> {
    if (!this.index?.isReady) {
      throw new IndexNotReadyError();
    }
    return runChat(this.ensureGraph(), question, toChatHistory(history));
  }

  async clearIndex(): Promise<void> {
    if (this.index) await this.index.clear();
  }
}

export class IndexNotReadyError extends Error {
  constructor() {
    super("No codebase has been ingested yet. Ingest a repository first.");
    this.name = "IndexNotReadyError";
  }
}
