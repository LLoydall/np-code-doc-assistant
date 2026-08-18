import path from "node:path";
import { config as loadEnvFiles } from "dotenv";
import { z } from "zod";

// Shared configuration lives in the repo-root .env (also used by the Vite dev
// proxy and docker compose); server/.env may override individual values.
// dotenv never overrides real environment variables, and earlier paths win.
loadEnvFiles({ path: [path.resolve(".env"), path.resolve("../.env")] });

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3001),
  DATA_DIR: z.string().default("./data"),
  // Model provider: "openai" (default) or "huggingface" (HF Inference Providers
  // router, OpenAI-compatible chat + feature-extraction embeddings).
  MODEL_PROVIDER: z.enum(["openai", "huggingface"]).default("openai"),
  // OpenAI is the default provider; both are overridable for experimentation.
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_BASE_URL: z.string().url().optional(),
  CHAT_MODEL: z.string().default("gpt-4o-mini"),
  EMBEDDING_MODEL: z.string().default("text-embedding-3-small"),
  // HuggingFace provider settings (used when MODEL_PROVIDER=huggingface).
  HF_TOKEN: z.string().optional(),
  HF_CHAT_MODEL: z.string().default("meta-llama/Llama-3.1-8B-Instruct"),
  HF_EMBEDDING_MODEL: z.string().default("BAAI/bge-small-en-v1.5"),
  // Router root; chat uses `${HF_BASE_URL}/v1`, embeddings `${HF_BASE_URL}/hf-inference`.
  HF_BASE_URL: z.string().url().default("https://router.huggingface.co"),
  // Optional token for private GitHub repos.
  GITHUB_TOKEN: z.string().optional(),
  // Retrieval tuning.
  TOP_K: z.coerce.number().int().min(1).max(50).default(8),
  // Minimum cosine similarity (MemoryVectorStore scores, higher = better).
  SCORE_THRESHOLD: z.coerce.number().min(-1).max(1).default(0.25),
  // Ingestion limits.
  MAX_FILE_BYTES: z.coerce.number().int().positive().default(200_000),
  MAX_FILES: z.coerce.number().int().positive().default(5_000),
  // Context management: hard cap on characters of retrieved context per answer.
  MAX_CONTEXT_CHARS: z.coerce.number().int().positive().default(12_000),
  // Chat history window (messages, not turns) sent to the model.
  MAX_HISTORY_MESSAGES: z.coerce.number().int().min(0).default(6),
  CHUNK_SIZE: z.coerce.number().int().positive().default(1_000),
  CHUNK_OVERLAP: z.coerce.number().int().min(0).default(150),
  // Request body limit for chat questions.
  MAX_QUESTION_CHARS: z.coerce.number().int().positive().default(4_000),
});

const env = envSchema.parse(process.env);

export const config = {
  ...env,
  DATA_DIR: path.resolve(env.DATA_DIR),
} as const;

export type AppConfig = typeof config;
