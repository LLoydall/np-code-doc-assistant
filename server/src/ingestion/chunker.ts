import { Document } from "@langchain/core/documents";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { config } from "../config.js";
import type { CodeFile } from "./loader.js";

/**
 * Language-aware chunking: we use the language-specific recursive splitter
 * where LangChain supports one (splits on function/class boundaries first),
 * and the generic recursive splitter otherwise. Each chunk is prefixed with
 * its file path so the embedding captures provenance and the LLM can cite it.
 */
const splitterCache = new Map<string, RecursiveCharacterTextSplitter>();

function getSplitter(language: string, splitterLang?: string): RecursiveCharacterTextSplitter {
  const key = splitterLang ?? "plain";
  const cached = splitterCache.get(key);
  if (cached) return cached;

  const params = { chunkSize: config.CHUNK_SIZE, chunkOverlap: config.CHUNK_OVERLAP };
  let splitter: RecursiveCharacterTextSplitter;
  if (splitterLang) {
    try {
      splitter = RecursiveCharacterTextSplitter.fromLanguage(
        splitterLang as Parameters<typeof RecursiveCharacterTextSplitter.fromLanguage>[0],
        params,
      );
    } catch {
      splitter = new RecursiveCharacterTextSplitter(params);
    }
  } else {
    splitter = new RecursiveCharacterTextSplitter(params);
  }
  splitterCache.set(key, splitter);
  return splitter;
}

export async function chunkFiles(files: CodeFile[]): Promise<Document[]> {
  const docs: Document[] = [];
  for (const file of files) {
    const splitter = getSplitter(file.language.language, file.language.splitter);
    const chunks = await splitter.splitText(file.content);
    chunks.forEach((chunk, index) => {
      docs.push(
        new Document({
          pageContent: `File: ${file.path}\n\n${chunk}`,
          metadata: {
            source: file.path,
            language: file.language.language,
            chunkIndex: index,
          },
        }),
      );
    });
  }
  return docs;
}
