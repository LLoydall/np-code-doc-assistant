import "dotenv/config";
import path from "node:path";
import { z } from "zod";

const envSchema = z.object({
  PORT: z.coerce.number().int().positive().default(3001),
  DATA_DIR: z.string().default("./data"),
  // OpenAI is the default provider; both are overridable for experimentation.
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_BASE_URL: z.string().url().optional(),
  CHAT_MODEL: z.string().default("gpt-4o-mini"),
  EMBEDDING_MODEL: z.string().default("text-embedding-3-small"),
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
