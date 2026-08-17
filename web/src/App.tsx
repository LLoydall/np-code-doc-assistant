import { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import { api, type ChatHistoryMessage, type SourceRef, type StatusResponse } from "./api";

interface ChatMessage {
  role: "user" | "assistant";
  content: string;
  sources?: SourceRef[];
  meta?: { latencyMs: number; model: string };
}

const SUGGESTED_QUESTIONS = [
  "Give me an overview of this codebase: what does it do and how is it structured?",
  "What are the main API endpoints and where are they defined?",
  "What dependencies does this project use?",
  "Where is the entry point and what happens on startup?",
];

export default function App() {
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [chatError, setChatError] = useState<string | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  const refreshStatus = useCallback(() => {
    api.status().then(setStatus).catch(() => setStatus(null));
  }, []);

  useEffect(refreshStatus, [refreshStatus]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, busy]);

  async function ask(question: string) {
    const q = question.trim();
    if (!q || busy) return;
    setChatError(null);
    setInput("");
    setBusy(true);
    setMessages((prev) => [...prev, { role: "user", content: q }]);
    try {
      const history: ChatHistoryMessage[] = messages.map((m) => ({ role: m.role, content: m.content }));
      const res = await api.chat(q, history);
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          content: res.answer,
          sources: res.sources,
          meta: { latencyMs: res.latencyMs, model: res.model },
        },
      ]);
    } catch (err) {
      setChatError(err instanceof Error ? err.message : "Something went wrong");
      setMessages((prev) => prev.slice(0, -1));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-mark">{"</>"}</span>
          <div>
            <h1>Code Documentation Assistant</h1>
            <p>RAG over any codebase</p>
          </div>
        </div>
        <IngestPanel status={status} onIngested={refreshStatus} />
        {status && (
          <div className="status-card">
            <h2>Model provider</h2>
            <dl>
              <dt>Provider</dt>
              <dd>{status.provider === "huggingface" ? "HuggingFace" : "OpenAI"}</dd>
              <dt>Chat</dt>
              <dd className="mono break">{status.models.chat}</dd>
              <dt>Embeddings</dt>
              <dd className="mono break">{status.models.embeddings}</dd>
            </dl>
          </div>
        )}
        {status?.ready && status.index && (
          <div className="status-card">
            <h2>Indexed codebase</h2>
            <dl>
              <dt>Source</dt>
              <dd className="mono break">{status.index.sourceLabel}</dd>
              <dt>Files</dt>
              <dd>{status.index.fileCount.toLocaleString()}</dd>
              <dt>Chunks</dt>
              <dd>{status.index.chunkCount.toLocaleString()}</dd>
              <dt>Ingested</dt>
              <dd>{new Date(status.index.ingestedAt).toLocaleString()}</dd>
            </dl>
            <button
              className="ghost danger"
              onClick={() => api.clearIndex().then(refreshStatus)}
            >
              Clear index
            </button>
          </div>
        )}
      </aside>

      <main className="chat">
        <div className="messages">
          {messages.length === 0 && (
            <div className="empty-state">
              <h2>Ask anything about the code</h2>
              <p>
                Ingest a GitHub repository or a local directory, then ask how it works,
                where functionality lives, what the API surface looks like, and more.
              </p>
              <div className="suggestions">
                {SUGGESTED_QUESTIONS.map((q) => (
                  <button key={q} onClick={() => ask(q)} disabled={!status?.ready || busy}>
                    {q}
                  </button>
                ))}
              </div>
              {!status?.ready && (
                <p className="hint">Ingest a codebase first to enable the assistant.</p>
              )}
            </div>
          )}
          {messages.map((m, i) => (
            <div key={i} className={`message ${m.role}`}>
              <div className="bubble">
                {m.role === "assistant" ? (
                  <ReactMarkdown>{m.content}</ReactMarkdown>
                ) : (
                  m.content
                )}
              </div>
              {m.sources && m.sources.length > 0 && (
                <div className="sources">
                  {m.sources.map((s) => (
                    <span key={s.path} className="source-chip" title={`relevance ${s.score}`}>
                      {s.path}
                    </span>
                  ))}
                </div>
              )}
              {m.meta && (
                <div className="meta">
                  {m.meta.latencyMs} ms · {m.meta.model}
                </div>
              )}
            </div>
          ))}
          {busy && (
            <div className="message assistant">
              <div className="bubble typing">
                <span />
                <span />
                <span />
              </div>
            </div>
          )}
          {chatError && <div className="error-banner">{chatError}</div>}
          <div ref={bottomRef} />
        </div>

        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            ask(input);
          }}
        >
          <input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder={status?.ready ? "Ask about the codebase…" : "Ingest a codebase to start…"}
            disabled={!status?.ready || busy}
            autoFocus
          />
          <button type="submit" disabled={!status?.ready || busy || !input.trim()}>
            Ask
          </button>
        </form>
      </main>
    </div>
  );
}

function IngestPanel({
  status,
  onIngested,
}: {
  status: StatusResponse | null;
  onIngested: () => void;
}) {
  const [mode, setMode] = useState<"github" | "local">("github");
  const [value, setValue] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const v = value.trim();
    if (!v || loading) return;
    setLoading(true);
    setError(null);
    setLastResult(null);
    try {
      const res = await api.ingest(
        mode === "github" ? { type: "github", url: v } : { type: "local", path: v },
      );
      setLastResult(
        `Indexed ${res.fileCount.toLocaleString()} files into ${res.chunkCount.toLocaleString()} chunks in ${(res.durationMs / 1000).toFixed(1)}s`,
      );
      setValue("");
      onIngested();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Ingestion failed");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="ingest-card">
      <div className="tabs">
        <button className={mode === "github" ? "active" : ""} onClick={() => setMode("github")}>
          GitHub repo
        </button>
        <button className={mode === "local" ? "active" : ""} onClick={() => setMode("local")}>
          Local folder
        </button>
      </div>
      <form onSubmit={submit}>
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={
            mode === "github"
              ? "https://github.com/owner/repo"
              : "Absolute path on the server, e.g. /path/to/repo"
          }
          disabled={loading}
        />
        <button type="submit" disabled={loading || !value.trim()}>
          {loading ? "Ingesting…" : status?.ready ? "Re-ingest" : "Ingest"}
        </button>
      </form>
      {loading && <p className="hint">Downloading, chunking and embedding — large repos take a minute.</p>}
      {error && <p className="error-text">{error}</p>}
      {lastResult && <p className="success-text">{lastResult}</p>}
    </div>
  );
}
