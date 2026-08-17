import { ChatOpenAI } from "@langchain/openai";
import { describe, expect, it } from "vitest";
import { config, type AppConfig } from "../config.js";
import { HuggingFaceEmbeddings } from "./hfEmbeddings.js";
import {
  createChatModel,
  createEmbeddings,
  hasCredentials,
  MissingCredentialError,
  resolvedModelNames,
} from "./models.js";

function withOverrides(overrides: Partial<AppConfig>): AppConfig {
  return { ...config, ...overrides };
}

describe("model factory", () => {
  it("requires OPENAI_API_KEY for the openai provider", () => {
    const cfg = withOverrides({ MODEL_PROVIDER: "openai", OPENAI_API_KEY: undefined });
    expect(hasCredentials(cfg)).toBe(false);
    expect(() => createChatModel(cfg)).toThrow(MissingCredentialError);
    expect(() => createEmbeddings(cfg)).toThrow(/OPENAI_API_KEY/);
  });

  it("requires HF_TOKEN for the huggingface provider", () => {
    const cfg = withOverrides({ MODEL_PROVIDER: "huggingface", HF_TOKEN: undefined });
    expect(hasCredentials(cfg)).toBe(false);
    expect(() => createChatModel(cfg)).toThrow(/HF_TOKEN/);
    expect(() => createEmbeddings(cfg)).toThrow(MissingCredentialError);
  });

  it("builds OpenAI models for the openai provider", () => {
    const cfg = withOverrides({ MODEL_PROVIDER: "openai", OPENAI_API_KEY: "sk-test" });
    expect(createChatModel(cfg)).toBeInstanceOf(ChatOpenAI);
    expect(createEmbeddings(cfg).constructor.name).toBe("OpenAIEmbeddings");
    expect(resolvedModelNames(cfg)).toEqual({
      chat: cfg.CHAT_MODEL,
      embeddings: cfg.EMBEDDING_MODEL,
    });
  });

  it("builds HF-backed models for the huggingface provider", () => {
    const cfg = withOverrides({ MODEL_PROVIDER: "huggingface", HF_TOKEN: "hf_test" });
    // Chat goes through the OpenAI-compatible HF router, so it is ChatOpenAI
    // with the HF base URL.
    const chat = createChatModel(cfg) as ChatOpenAI;
    expect(chat).toBeInstanceOf(ChatOpenAI);
    expect(chat.model).toBe(cfg.HF_CHAT_MODEL);
    expect(createEmbeddings(cfg)).toBeInstanceOf(HuggingFaceEmbeddings);
    expect(resolvedModelNames(cfg)).toEqual({
      chat: cfg.HF_CHAT_MODEL,
      embeddings: cfg.HF_EMBEDDING_MODEL,
    });
    expect(hasCredentials(cfg)).toBe(true);
  });
});
