import { Document } from "@langchain/core/documents";
import { FakeListChatModel } from "@langchain/core/utils/testing";
import { describe, expect, it, vi } from "vitest";
import { buildChatGraph, runChat, toChatHistory } from "./graph.js";
import { NO_CONTEXT_ANSWER } from "./prompts.js";
import type { CodebaseIndex } from "./store.js";

function fakeIndex(hits: Array<{ document: Document; score: number }>): CodebaseIndex {
  return {
    search: vi.fn(async () => hits),
    stats: { sourceLabel: "test/repo" },
  } as unknown as CodebaseIndex;
}

describe("chat graph", () => {
  it("answers with retrieved context and reports sources", async () => {
    const index = fakeIndex([
      { document: new Document({ pageContent: "File: src/a.ts\n\nexport const a = 1;", metadata: { source: "src/a.ts" } }), score: 0.9 },
    ]);
    const model = new FakeListChatModel({ responses: ["The answer is in `src/a.ts`."] });
    const graph = buildChatGraph({ index, model });

    const result = await runChat(graph, "where is a defined?", []);
    expect(result.answer).toBe("The answer is in `src/a.ts`.");
    expect(result.sources).toEqual([{ path: "src/a.ts", score: 0.9 }]);
    expect(result.noRelevantContext).toBe(false);
    expect(index.search).toHaveBeenCalledOnce();
  });

  it("short-circuits without calling the LLM when nothing is retrieved", async () => {
    const index = fakeIndex([]);
    const model = new FakeListChatModel({ responses: ["should never be used"] });
    const graph = buildChatGraph({ index, model });

    const result = await runChat(graph, "unanswerable?", []);
    expect(result.answer).toBe(NO_CONTEXT_ANSWER);
    expect(result.sources).toEqual([]);
    expect(result.noRelevantContext).toBe(true);
  });
});

describe("toChatHistory", () => {
  it("maps wire roles to message classes and drops empties", () => {
    const history = toChatHistory([
      { role: "user", content: "hi" },
      { role: "assistant", content: "hello" },
      { role: "user", content: "" },
    ]);
    expect(history).toHaveLength(2);
    expect(history[0]._getType()).toBe("human");
    expect(history[1]._getType()).toBe("ai");
  });

  it("tolerates missing history", () => {
    expect(toChatHistory(undefined)).toEqual([]);
  });
});
