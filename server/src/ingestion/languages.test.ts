import { describe, expect, it } from "vitest";
import { getLanguageInfo } from "./languages.js";

describe("getLanguageInfo", () => {
  it("maps common code extensions", () => {
    expect(getLanguageInfo("src/index.ts")?.splitter).toBe("ts");
    expect(getLanguageInfo("app/main.py")?.splitter).toBe("python");
    expect(getLanguageInfo("cmd/server.go")?.splitter).toBe("go");
    expect(getLanguageInfo("README.md")?.splitter).toBe("markdown");
  });

  it("matches case-insensitively", () => {
    expect(getLanguageInfo("SRC/APP.TS")?.language).toBe("typescript");
  });

  it("recognises special filenames", () => {
    expect(getLanguageInfo("Dockerfile")?.language).toBe("dockerfile");
    expect(getLanguageInfo("services/api/Makefile")?.language).toBe("makefile");
  });

  it("rejects binary and media extensions", () => {
    expect(getLanguageInfo("logo.png")).toBeNull();
    expect(getLanguageInfo("archive.zip")).toBeNull();
    expect(getLanguageInfo("module.wasm")).toBeNull();
  });

  it("rejects lockfiles and extension-less files", () => {
    expect(getLanguageInfo("package-lock.json")).toBeNull();
    expect(getLanguageInfo("LICENSE")).toBeNull();
  });
});
