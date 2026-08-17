import type { Embeddings } from "@langchain/core/embeddings";
import type { BaseChatModel } from "@langchain/core/language_models/chat_models";
import { ChatOpenAI, OpenAIEmbeddings } from "@langchain/openai";
import type { AppConfig } from "../config.js";
import { HuggingFaceEmbeddings } from "./hfEmbeddings.js";

export class MissingCredentialError extends Error {
  constructor(envVar: string, provider: string) {
    super(
      `${envVar} is not configured. Set it in the server environment to use the "${provider}" model provider.`,
    );
    this.name = "MissingCredentialError";
  }
}

export function hasCredentials(config: AppConfig): boolean {
  return config.MODEL_PROVIDER === "huggingface"
    ? Boolean(config.HF_TOKEN)
    : Boolean(config.OPENAI_API_KEY);
}

/** Model names as actually used, for status reporting and chat metadata. */
export function resolvedModelNames(config: AppConfig): { chat: string; embeddings: string } {
  return config.MODEL_PROVIDER === "huggingface"
    ? { chat: config.HF_CHAT_MODEL, embeddings: config.HF_EMBEDDING_MODEL }
    : { chat: config.CHAT_MODEL, embeddings: config.EMBEDDING_MODEL };
}

/**
 * Chat model factory. HuggingFace Inference Providers expose an
 * OpenAI-compatible chat-completions endpoint, so both providers use
 * ChatOpenAI — only the base URL, key and model differ.
 */
export function createChatModel(config: AppConfig): BaseChatModel {
  if (config.MODEL_PROVIDER === "huggingface") {
    if (!config.HF_TOKEN) throw new MissingCredentialError("HF_TOKEN", "huggingface");
    return new ChatOpenAI({
      apiKey: config.HF_TOKEN,
      model: config.HF_CHAT_MODEL,
      temperature: 0,
      configuration: { baseURL: `${config.HF_BASE_URL}/v1` },
    });
  }
  if (!config.OPENAI_API_KEY) throw new MissingCredentialError("OPENAI_API_KEY", "openai");
  return new ChatOpenAI({
    apiKey: config.OPENAI_API_KEY,
    model: config.CHAT_MODEL,
    temperature: 0,
    configuration: config.OPENAI_BASE_URL ? { baseURL: config.OPENAI_BASE_URL } : undefined,
  });
}

export function createEmbeddings(config: AppConfig): Embeddings {
  if (config.MODEL_PROVIDER === "huggingface") {
    if (!config.HF_TOKEN) throw new MissingCredentialError("HF_TOKEN", "huggingface");
    return new HuggingFaceEmbeddings({
      apiKey: config.HF_TOKEN,
      model: config.HF_EMBEDDING_MODEL,
      baseUrl: config.HF_BASE_URL,
    });
  }
  if (!config.OPENAI_API_KEY) throw new MissingCredentialError("OPENAI_API_KEY", "openai");
  return new OpenAIEmbeddings({
    apiKey: config.OPENAI_API_KEY,
    model: config.EMBEDDING_MODEL,
    configuration: config.OPENAI_BASE_URL ? { baseURL: config.OPENAI_BASE_URL } : undefined,
  });
}
