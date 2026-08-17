# AGENTS.md — guidance for AI coding agents working in this repo

## Layout

- `server/` — Node.js + TypeScript API (Express). LangChain/LangGraph RAG lives here.
  - `src/ingestion/` — loading code from GitHub/local dirs, language detection, chunking.
  - `src/rag/` — vector index (`store.ts`), LangGraph chat graph (`graph.ts`), prompts (`prompts.ts`).
  - `src/service.ts` — application service wiring; instantiated per-process (and per-test).
  - `src/app.ts` — HTTP layer only; keep business logic out of it.
- `web/` — React + Vite frontend, proxies `/api` to the server in dev.
- `examples/sample-codebase/` — tiny fixture app used to demo local ingestion.

## Commands

- Server: `cd server && npm install && npm run dev` / `npm test` / `npm run typecheck` / `npm run build`.
- Web: `cd web && npm install && npm run dev` / `npm run build`.
- Full stack in one container: `docker compose up --build` (needs `OPENAI_API_KEY`).

## Conventions

- TypeScript strict mode everywhere; ESM with `.js` import suffixes in the server (NodeNext).
- Tests are Vitest, colocated as `*.test.ts`, and must not call external APIs — use
  fakes from `@langchain/core/utils/testing`.
- Config only via `server/src/config.ts` (zod-validated env). Never read `process.env` elsewhere.
- Prompts live in `server/src/rag/prompts.ts` so changes are reviewable in git.
- Keep changes minimal and match surrounding style; don't add dependencies without
  checking whether an existing one already does the job.

## Definition of done

`npm test`, `npm run typecheck`, and both builds pass before declaring a change complete.
