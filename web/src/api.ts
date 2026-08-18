export interface SourceRef {
  path: string;
  score: number;
}

export interface ChatResponse {
  answer: string;
  sources: SourceRef[];
  model: string;
  latencyMs: number;
  noRelevantContext: boolean;
}

export interface ChatHistoryMessage {
  role: "user" | "assistant";
  content: string;
}

export interface StatusResponse {
  ready: boolean;
  index: {
    sourceLabel: string;
    ingestedAt: string;
    fileCount: number;
    chunkCount: number;
    embeddingModel: string;
  } | null;
  provider: "openai" | "huggingface";
  models: { chat: string; embeddings: string };
  retrieval: { topK: number; scoreThreshold: number };
}

export interface IngestResponse {
  source: string;
  fileCount: number;
  chunkCount: number;
  durationMs: number;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, {
    headers: { "Content-Type": "application/json" },
    ...init,
  });
  const isJson = (res.headers.get("content-type") ?? "").includes("application/json");
  const body = isJson ? await res.json().catch(() => ({})) : {};
  if (!res.ok) {
    throw new Error((body as { error?: string }).error ?? `Request failed: HTTP ${res.status}`);
  }
  if (!isJson) {
    // A static host answering API paths with index.html would otherwise
    // surface as an inscrutable crash downstream.
    throw new Error("The API returned a non-JSON response — is the backend running?");
  }
  return body as T;
}

export const api = {
  status: () => request<StatusResponse>("/api/status"),
  ingest: (source: { type: "github"; url: string } | { type: "local"; path: string }) =>
    request<IngestResponse>("/api/ingest", { method: "POST", body: JSON.stringify({ source }) }),
  chat: (question: string, history: ChatHistoryMessage[]) =>
    request<ChatResponse>("/api/chat", { method: "POST", body: JSON.stringify({ question, history }) }),
  clearIndex: () => request<{ cleared: boolean }>("/api/index", { method: "DELETE" }),
};
