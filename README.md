# Code Documentation Assistant

A fullstack app that ingests a codebase — a public/private GitHub repo or a local
folder — and lets you have a conversation with it: how it works, where
functionality is implemented, what the API surface looks like, which dependencies
it uses, and so on. Answers cite the files they came from.

- **Server:** Node.js + TypeScript + Express
- **Agent orchestration:** LangChain.js + LangGraph (state-machine RAG graph)
- **Frontend:** React + Vite
- **Model providers:** OpenAI (default) or HuggingFace Inference Providers —
  switch with `MODEL_PROVIDER=huggingface`
- **Retrieval:** embedding search over an in-memory vector index with disk persistence

![Screenshot](docs/screenshot.png)
<!-- TODO: add a screenshot of the running app (docs/screenshot.png) and, if time permits, a short demo video -->

## Quick setup

Prerequisites: Node.js ≥ 20, and either an OpenAI API key **or** a HuggingFace
token (with Inference Providers access).

**Option A — Docker (everything in one container):**

```sh
cp .env.example .env   # add OPENAI_API_KEY, or set MODEL_PROVIDER=huggingface + HF_TOKEN
docker compose up --build
# open http://localhost:3001
```

**Option B — local dev:**

```sh
cp .env.example .env                  # shared config: server, Vite proxy and compose all read it
cd server && npm install && npm run dev   # API on :$PORT (default 3001)
cd web && npm install && npm run dev      # UI on :5173 (proxies /api to :$PORT)
```

Configuration is a single root `.env`. The server additionally reads
`server/.env` as an override, and real environment variables win over both;
the Vite dev proxy resolves the backend port from the same files, so changing
`PORT` in one place keeps everything in sync.

**Option C — Railway:**

1. Create a new Railway project from this repo — `railway.toml` pins the
   builder to the root `Dockerfile` (without it, Railpack can misdetect the
   Vite app and serve it as a static site with no API). Railway injects
   `PORT` at runtime, which the server already honours.
2. Add a **Railway Volume** mounted at `/app/data` so the vector index
   survives redeploys (without one, the index is rebuilt per deploy).
3. Set variables: `OPENAI_API_KEY`, or `MODEL_PROVIDER=huggingface` + `HF_TOKEN`
   (plus optional `GITHUB_TOKEN`).

The Dockerfile intentionally has no `VOLUME` directive — Railway's builder
rejects it, and it's only metadata everywhere else (compose declares its own
volume; `docker run -v` never needed it).

Then, in the UI:

1. Paste a GitHub URL (e.g. `https://github.com/expressjs/express`) or a local
   absolute path (try `./examples/sample-codebase` — a tiny demo app included in
   this repo) and click **Ingest**.
2. Ask questions in the chat. Every answer lists the source files it used.

## Architecture

```
┌────────────┐   HTTP    ┌──────────────────────────────────────────────┐
│ React (web)│──────────▶│ Express API (server/src/app.ts)              │
└────────────┘           │                                              │
                         │  POST /api/ingest ──▶ Ingestion pipeline     │
                         │    load (GitHub tarball / local walk)         │
                         │    → language-aware chunking                  │
                         │    → embed → CodebaseIndex (vector store)     │
                         │                                              │
                         │  POST /api/chat ────▶ LangGraph chat graph    │
                         │    retrieve → generate → answer + sources     │
                         └──────────────────────────────────────────────┘
```

Two deliberate separations:

- **`service.ts` owns all application logic**; `app.ts` is a thin HTTP adapter
  (validation → service → status codes). The service is a class so tests can
  wire in fakes.
- **The vector index is hidden behind `CodebaseIndex`** (`server/src/rag/store.ts`),
  so swapping the in-memory store for pgvector/Qdrant later touches one file.

### The LangGraph chat graph

`server/src/rag/graph.ts` models the assistant as a small state machine:

```
START → retrieve → generate → END
```

- **retrieve** — embeds the question, runs similarity search (`TOP_K`, filtered by
  `SCORE_THRESHOLD`), logs hit counts and top score.
- **generate** — assembles the prompt (system rules + retrieved context + recent
  chat history + question) and calls the chat model. If retrieval found nothing,
  it short-circuits with an honest "I couldn't find that" answer **without an LLM
  call** — a guardrail that is both cheaper and less hallucination-prone.

The graph is intentionally simple, but modelling it in LangGraph (rather than an
ad-hoc function chain) means query rewriting, retrieval grading, or tool-using
steps slot in as extra nodes without restructuring the service.

## RAG/LLM approach & decisions

**LLM: `gpt-4o-mini` via OpenAI (default), or any chat model hosted on
HuggingFace Inference Providers.** Considered: GPT-4o, Claude, local models.
For a Q&A-over-code workload, answer quality differences between the mini and
flagship tiers are small relative to retrieval quality, and mini is ~30×
cheaper and noticeably faster. Temperature is pinned to 0 for factual,
reproducible answers.

The provider is selected with `MODEL_PROVIDER=openai|huggingface`
(`server/src/rag/models.ts`). HuggingFace Inference Providers expose an
OpenAI-compatible chat-completions endpoint, so both providers use LangChain's
`ChatOpenAI` — only the base URL, key, and model differ — which means the whole
LangGraph chain works identically under either provider. The base URLs are
configurable, so any OpenAI-compatible gateway (Azure OpenAI, a LiteLLM proxy,
etc.) works without code changes.

**Embeddings: `text-embedding-3-small` (OpenAI) or
`BAAI/bge-small-en-v1.5` (HuggingFace).** Considered:
`text-embedding-3-large`, running open-source models fully locally. The small
OpenAI model is cheap, fast, and strong on code; the large model's gains don't
justify 4× the cost for this use case. On the HF side, the default is the most
downloaded feature-extraction model on the Inference Providers router (384
dims, ~33M params — same class as MiniLM, stronger on MTEB; MiniLM itself is
only mapped to the sentence-similarity task there, not usable as an embedder).
Embeddings call the router through a small `Embeddings` implementation
(`server/src/rag/hfEmbeddings.ts`) written directly over `fetch` — the
`@langchain/community` package was deliberately rejected here because its peer
dependency ranges conflict with the rest of this tree, and the actual
integration is a single POST. A fully local model (e.g. via Ollama) would
remove the external dependency but adds an ops burden that fights the "simple
to run" goal; it slots into the same factory if wanted.

**Vector database: in-memory store with JSON snapshot persistence.** Considered:
Qdrant, pgvector, Chroma. For a single-codebase, single-user demo, running a
separate database is pure overhead — the index for even a large repo is a few
thousand vectors. The store persists to disk so restarts don't trigger
re-ingestion, and it sits behind a small class interface so a real database is a
drop-in upgrade (see "Productionizing").

**Orchestration: LangChain + LangGraph.** Considered: hand-rolled retrieval
functions, LlamaIndex, a fully autonomous ReAct agent. LangChain gives
battle-tested integrations (splitters, embeddings, models); LangGraph gives an
explicit, inspectable state machine with per-node logging — which beats a clever
agent loop for a use case that is, honestly, 95% retrieve-and-summarize. A ReAct
agent would add latency, cost, and failure modes without better answers.

**Chunking: language-aware recursive splitting.** Files are split with
`RecursiveCharacterTextSplitter.fromLanguage()` where the language is supported
(splits on class/function boundaries before falling back to paragraphs/lines),
1000 chars with 150 overlap. Every chunk is prefixed with `File: <path>` so the
embedding itself carries provenance — this makes citation reliable instead of
relying on metadata alone. Files are filtered by extension (code + docs only),
size, and NUL-byte content; lockfiles, `node_modules`, build output, and binary
files are excluded.

**Retrieval: plain top-k similarity with a score floor.** `TOP_K=8`,
`SCORE_THRESHOLD=0.25` (cosine similarity). Considered: hybrid BM25+vector,
re-ranking, MMR. Those help at scale or with noisy corpora; for a focused
codebase Q&A they add complexity before adding value. The score floor is the
more important lever — it's what powers the "don't answer what you don't know"
guardrail.

**Prompt & context management.** The system prompt (in
`server/src/rag/prompts.ts`, version-controlled like code) instructs the model
to answer only from retrieved context, cite file paths, keep snippets short, and
admit when context is insufficient. Retrieved context is hard-capped
(`MAX_CONTEXT_CHARS`, default 12k chars) so large retrievals can't blow the
context window; chat history is windowed to the last 6 messages. Follow-up
questions ("where is *that* called?") work because history travels with the
request.

**Guardrails.**

- No relevant retrieval → no LLM call, canned honest answer.
- Answer-only-from-context system prompt with mandatory file citations.
- Zod validation on every API input; question length caps; rate limiting on
  `/api`; request size limits.
- Ingestion caps (`MAX_FILES`, `MAX_FILE_BYTES`) protect embedding quota.
- Single-flight ingestion: a second ingest can't interleave with one in progress.

**Quality controls.** Unit tests cover the chunker, the loader (URL parsing,
file filtering), the vector store (including persistence round-trips), and the
chat graph — including the no-context guardrail — using LangChain's fake
embeddings/models, so tests never touch the network or an API key.

**Observability.** Structured JSON logs for every HTTP request (method, path,
status, latency), ingestion phases (files → chunks → embedded, durations), and
each chat answer (latency, #sources, top retrieval score). This is the minimum
that stays useful: in production you'd ship these to a log aggregator and enable
LangSmith tracing for the LLM calls.

## Key technical decisions

- **GitHub ingestion via codeload tarballs**, not `git clone`: no git binary
  needed in the container, shallow by construction, works with a token for
  private repos.
- **One container serves both apps** (multi-stage Dockerfile: Vite build →
  `public/` served by Express). Fewer moving parts for a reviewer; the split
  into two services is trivial if ever needed.
- **Synchronous ingestion endpoint.** Chunking + embedding a typical repo takes
  seconds-to-a-minute; the UI shows progress. A job queue is the right next step
  (below), not the right first step.
- **Index replacement is atomic-ish**: the new index is fully built before it
  replaces the old one in memory, so chat never sees a half-built index.

## Engineering standards

Followed: strict TypeScript on both apps; ESM with explicit module boundaries;
env config validated once with zod (`config.ts`) instead of scattered
`process.env` reads; colocated Vitest tests with no network calls; lockfiles
committed; `npm ci` in Docker; non-root container user; `AGENTS.md` documenting
conventions for future contributors (human or AI).

Deliberately skipped (acknowledged, not forgotten): no streaming responses (SSE)
— answers arrive whole; no auth/multi-tenancy (single shared index); no
incremental re-ingestion (re-ingesting replaces the whole index); no lint/format
tooling config (would add ESLint + Prettier in a team setting); no CI workflow
file.

## Productionizing / deploying to a hyperscaler

- **Vector store** → managed pgvector (AWS RDS/Aurora, GCP Cloud SQL, Azure
  Database for PostgreSQL) or Qdrant/Weaviate/Elastic if hybrid search and
  re-ranking enter the picture. The `CodebaseIndex` interface isolates this
  change.
- **Ingestion** → async job queue (SQS + worker, or Cloud Run Jobs/Pub/Sub):
  upload → enqueue → worker chunks/embeds → writes index → notifies. Required
  for large repos and concurrent users.
- **Compute** → the server is a stateless container already (index externalized
  via the store interface + data volume); run on ECS/Fargate, Cloud Run, or ACA
  behind a load balancer with horizontal autoscaling.
- **Storage/state** → per-workspace indexes (tenant id in metadata), S3/GCS for
  raw repo snapshots.
- **LLM access** → provider gateway with retries, timeouts, token budgets, and
  per-tenant rate limits; Azure OpenAI or Bedrock for data-residency needs.
- **Observability** → OpenTelemetry traces + LangSmith for LLM spans, Prometheus
  metrics, alerting on retrieval-floor hit rates (a proxy for answer quality).
- **Quality at scale** → an eval harness (golden Q&A set per repo, judged for
  citation accuracy), regression-gated in CI.

## How AI tools were used

This project was built with an AI pair-programmer (Kimi Code CLI). The workflow:
I set the architecture and constraints (stack, module boundaries, what *not* to
build), the agent drafted modules and tests, and I reviewed diffs, ran the test
suite, and corrected course — e.g. the agent's own test suite caught a
string-literal bug in the binary-file filter before any manual testing did.
Do's: give the agent an `AGENTS.md` with conventions and a definition of done;
keep tasks small and verifiable; require tests that don't hit the network.
Don'ts: don't accept generated code you haven't read; don't let it add
dependencies or abstractions you didn't ask for; don't paste generated prose
into docs that are supposed to reflect your own reasoning.

## What I'd do differently with more time

- Allow multiple concurrent ingestions, with a job queue and per-workspace indexes.
- Streaming answers over SSE (the graph supports `streamEvents`; the UI already
  has the typing indicator).
- Incremental ingestion keyed on file hashes, and multiple named indexes with a
  picker in the UI.
- Query rewriting as a LangGraph node before retrieval (better follow-ups), and
  retrieval grading to retry with a rewritten query when the score floor trips.
- Hybrid search (keyword + vector) — code questions often hinge on exact
  identifiers, which pure embedding search can miss.
- A small eval set with citation-accuracy checks, wired into CI.
- File-content preview when clicking a source chip.

## API reference

| Method | Path           | Body                                             | Returns                                   |
|--------|----------------|--------------------------------------------------|-------------------------------------------|
| GET    | `/api/health`  | —                                                | `{ ok }`                                  |
| GET    | `/api/status`  | —                                                | index stats + model/retrieval config      |
| POST   | `/api/ingest`  | `{ source: { type: "github", url } \| { type: "local", path } }` | `{ source, fileCount, chunkCount, durationMs }` |
| POST   | `/api/chat`    | `{ question, history? }`                         | `{ answer, sources, model, latencyMs, noRelevantContext }` |
| DELETE | `/api/index`   | —                                                | `{ cleared: true }`                       |
