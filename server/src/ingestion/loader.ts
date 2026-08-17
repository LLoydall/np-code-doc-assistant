import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import * as tar from "tar";
import { config } from "../config.js";
import { getLanguageInfo, IGNORED_DIRECTORIES, type LanguageInfo } from "./languages.js";

export interface CodeFile {
  /** Repo-relative path, e.g. "src/index.ts". */
  path: string;
  content: string;
  language: LanguageInfo;
}

export interface LoadedSource {
  /** Human-readable label, e.g. "github:owner/repo@main" or "local:/abs/path". */
  label: string;
  files: CodeFile[];
}

async function walk(dir: string, root: string, files: CodeFile[]): Promise<void> {
  if (files.length >= config.MAX_FILES) return;
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (files.length >= config.MAX_FILES) return;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (IGNORED_DIRECTORIES.has(entry.name.toLowerCase())) continue;
      await walk(full, root, files);
    } else if (entry.isFile()) {
      const language = getLanguageInfo(entry.name);
      if (!language) continue;
      const stat = await fs.stat(full);
      if (stat.size === 0 || stat.size > config.MAX_FILE_BYTES) continue;
      const content = await fs.readFile(full, "utf8");
      // Skip files with NUL bytes — almost certainly binary misdetection.
      if (content.includes("\0")) continue;
      files.push({ path: path.relative(root, full), content, language });
    }
  }
}

export async function loadLocalDirectory(dirPath: string): Promise<LoadedSource> {
  const resolved = path.resolve(dirPath);
  const stat = await fs.stat(resolved).catch(() => null);
  if (!stat?.isDirectory()) {
    throw new Error(`Local path is not a directory: ${dirPath}`);
  }
  const files: CodeFile[] = [];
  await walk(resolved, resolved, files);
  return { label: `local:${resolved}`, files };
}

export interface GitHubRef {
  owner: string;
  repo: string;
  ref?: string;
}

/** Accepts https://github.com/owner/repo[.git][/tree/<ref>] or owner/repo. */
export function parseGitHubUrl(input: string): GitHubRef {
  const trimmed = input.trim().replace(/\.git$/, "").replace(/\/+$/, "");
  const short = trimmed.match(/^([\w.-]+)\/([\w.-]+)$/);
  if (short) return { owner: short[1], repo: short[2] };

  const url = new URL(trimmed);
  if (url.hostname !== "github.com") {
    throw new Error(`Not a GitHub URL: ${input}`);
  }
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length < 2) throw new Error(`Cannot parse GitHub URL: ${input}`);
  const ref = parts[2] === "tree" && parts[3] ? parts.slice(3).join("/") : undefined;
  return { owner: parts[0], repo: parts[1], ref };
}

async function resolveDefaultBranch(owner: string, repo: string): Promise<string> {
  const headers: Record<string, string> = { "User-Agent": "code-doc-assistant" };
  if (config.GITHUB_TOKEN) headers.Authorization = `Bearer ${config.GITHUB_TOKEN}`;
  const res = await fetch(`https://api.github.com/repos/${owner}/${repo}`, { headers });
  if (!res.ok) {
    throw new Error(`GitHub API error ${res.status} resolving ${owner}/${repo}`);
  }
  const data = (await res.json()) as { default_branch?: string };
  return data.default_branch ?? "main";
}

/**
 * Downloads a repo tarball from codeload (no git binary needed) and extracts
 * it to a temp dir. Works for private repos when GITHUB_TOKEN is set.
 */
export async function loadGitHubRepo(input: string): Promise<LoadedSource> {
  const { owner, repo, ref } = parseGitHubUrl(input);
  const resolvedRef = ref ?? (await resolveDefaultBranch(owner, repo));
  const tarballUrl = `https://codeload.github.com/${owner}/${repo}/tar.gz/${resolvedRef}`;

  const headers: Record<string, string> = { "User-Agent": "code-doc-assistant" };
  if (config.GITHUB_TOKEN) headers.Authorization = `Bearer ${config.GITHUB_TOKEN}`;
  const res = await fetch(tarballUrl, { headers, redirect: "follow" });
  if (!res.ok || !res.body) {
    throw new Error(`Failed to download ${owner}/${repo}@${resolvedRef}: HTTP ${res.status}`);
  }

  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "cda-repo-"));
  const tarballPath = path.join(tmpDir, "repo.tar.gz");
  await fs.writeFile(tarballPath, Buffer.from(await res.arrayBuffer()));

  const extractDir = path.join(tmpDir, "extract");
  await fs.mkdir(extractDir);
  await tar.x({ file: tarballPath, cwd: extractDir });

  // codeload tarballs contain a single top-level dir like "repo-ref/".
  const topLevel = await fs.readdir(extractDir);
  if (topLevel.length !== 1) {
    throw new Error("Unexpected tarball layout from GitHub");
  }
  const root = path.join(extractDir, topLevel[0]);
  const files: CodeFile[] = [];
  await walk(root, root, files);
  return { label: `github:${owner}/${repo}@${resolvedRef}`, files };
}
