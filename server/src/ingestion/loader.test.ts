import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { loadLocalDirectory, parseGitHubUrl } from "./loader.js";

describe("parseGitHubUrl", () => {
  it("parses shorthand owner/repo", () => {
    expect(parseGitHubUrl("langchain-ai/langchainjs")).toEqual({
      owner: "langchain-ai",
      repo: "langchainjs",
      ref: undefined,
    });
  });

  it("parses full URLs, with and without .git and trailing slash", () => {
    expect(parseGitHubUrl("https://github.com/a/b")).toEqual({ owner: "a", repo: "b", ref: undefined });
    expect(parseGitHubUrl("https://github.com/a/b.git")).toEqual({ owner: "a", repo: "b", ref: undefined });
    expect(parseGitHubUrl("https://github.com/a/b/")).toEqual({ owner: "a", repo: "b", ref: undefined });
  });

  it("extracts a branch from /tree/ URLs", () => {
    expect(parseGitHubUrl("https://github.com/a/b/tree/dev")).toEqual({ owner: "a", repo: "b", ref: "dev" });
    expect(parseGitHubUrl("https://github.com/a/b/tree/feature/x")).toEqual({
      owner: "a",
      repo: "b",
      ref: "feature/x",
    });
  });

  it("rejects non-GitHub URLs", () => {
    expect(() => parseGitHubUrl("https://gitlab.com/a/b")).toThrow();
  });
});

describe("loadLocalDirectory", () => {
  let root: string;

  beforeAll(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), "cda-loader-test-"));
    await fs.mkdir(path.join(root, "src"), { recursive: true });
    await fs.mkdir(path.join(root, "node_modules", "dep"), { recursive: true });
    await fs.writeFile(path.join(root, "src", "index.ts"), "export const x = 1;\n");
    await fs.writeFile(path.join(root, "README.md"), "# hello\n");
    await fs.writeFile(path.join(root, "node_modules", "dep", "index.js"), "module.exports = {};\n");
    await fs.writeFile(path.join(root, "image.png"), "not really a png");
    await fs.writeFile(path.join(root, "binary.ts"), Buffer.from("has nul \0 byte"));
  });

  afterAll(async () => {
    await fs.rm(root, { recursive: true, force: true });
  });

  it("loads code files with repo-relative paths", async () => {
    const { files, label } = await loadLocalDirectory(root);
    const paths = files.map((f) => f.path).sort();
    expect(paths).toEqual(["README.md", path.join("src", "index.ts")].sort());
    expect(label).toContain("local:");
  });

  it("skips ignored directories, binaries and NUL-containing files", async () => {
    const { files } = await loadLocalDirectory(root);
    expect(files.some((f) => f.path.includes("node_modules"))).toBe(false);
    expect(files.some((f) => f.path.endsWith(".png"))).toBe(false);
    expect(files.some((f) => f.path === "binary.ts")).toBe(false);
  });

  it("throws for a missing directory", async () => {
    await expect(loadLocalDirectory(path.join(root, "nope"))).rejects.toThrow();
  });
});
