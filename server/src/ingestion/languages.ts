/**
 * Extension → language metadata. `splitter` values map onto the languages
 * supported by RecursiveCharacterTextSplitter.fromLanguage; everything else
 * falls back to the generic text splitter.
 */
export interface LanguageInfo {
  language: string;
  splitter?: string;
}

const EXTENSION_MAP: Record<string, LanguageInfo> = {
  ".ts": { language: "typescript", splitter: "ts" },
  ".tsx": { language: "typescript", splitter: "ts" },
  ".mts": { language: "typescript", splitter: "ts" },
  ".cts": { language: "typescript", splitter: "ts" },
  ".js": { language: "javascript", splitter: "js" },
  ".jsx": { language: "javascript", splitter: "js" },
  ".mjs": { language: "javascript", splitter: "js" },
  ".cjs": { language: "javascript", splitter: "js" },
  ".py": { language: "python", splitter: "python" },
  ".go": { language: "go", splitter: "go" },
  ".rs": { language: "rust", splitter: "rust" },
  ".java": { language: "java", splitter: "java" },
  ".kt": { language: "kotlin", splitter: "java" },
  ".kts": { language: "kotlin", splitter: "java" },
  ".rb": { language: "ruby", splitter: "ruby" },
  ".php": { language: "php", splitter: "php" },
  ".c": { language: "c", splitter: "c" },
  ".h": { language: "c", splitter: "c" },
  ".cpp": { language: "cpp", splitter: "cpp" },
  ".cc": { language: "cpp", splitter: "cpp" },
  ".cxx": { language: "cpp", splitter: "cpp" },
  ".hpp": { language: "cpp", splitter: "cpp" },
  ".cs": { language: "csharp", splitter: "csharp" },
  ".swift": { language: "swift", splitter: "swift" },
  ".scala": { language: "scala", splitter: "scala" },
  ".lua": { language: "lua", splitter: "lua" },
  ".sol": { language: "solidity", splitter: "sol" },
  ".md": { language: "markdown", splitter: "markdown" },
  ".mdx": { language: "markdown", splitter: "markdown" },
  ".html": { language: "html", splitter: "html" },
  ".htm": { language: "html", splitter: "html" },
  ".css": { language: "css" },
  ".scss": { language: "scss" },
  ".less": { language: "less" },
  ".json": { language: "json" },
  ".yaml": { language: "yaml" },
  ".yml": { language: "yaml" },
  ".toml": { language: "toml" },
  ".xml": { language: "xml" },
  ".sql": { language: "sql" },
  ".sh": { language: "shell" },
  ".bash": { language: "shell" },
  ".zsh": { language: "shell" },
  ".dockerfile": { language: "dockerfile" },
  ".env.example": { language: "dotenv" },
  ".txt": { language: "text" },
  ".graphql": { language: "graphql" },
  ".proto": { language: "protobuf" },
};

/** Extensions we explicitly never index (binaries, media, archives, locks). */
const IGNORED_EXTENSIONS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".svg", ".bmp", ".tiff",
  ".mp3", ".mp4", ".mov", ".avi", ".wav", ".webm",
  ".zip", ".gz", ".tar", ".rar", ".7z", ".bz2",
  ".pdf", ".doc", ".docx", ".xls", ".xlsx", ".ppt", ".pptx",
  ".woff", ".woff2", ".ttf", ".otf", ".eot",
  ".exe", ".dll", ".so", ".dylib", ".a", ".o", ".class", ".pyc",
  ".lock", ".bin", ".db", ".sqlite", ".wasm",
]);

/** Directory names never descended into. */
export const IGNORED_DIRECTORIES = new Set([
  "node_modules", ".git", ".svn", ".hg",
  "dist", "build", "out", "target", "coverage",
  ".next", ".nuxt", ".cache", ".turbo", ".vercel",
  "vendor", "third_party", "__pycache__", ".pytest_cache", ".mypy_cache",
  ".venv", "venv", "env", ".idea", ".vscode",
]);

/** Exact filenames never indexed. */
const IGNORED_FILES = new Set([
  "package-lock.json", "yarn.lock", "pnpm-lock.yaml", "composer.lock",
  "poetry.lock", "cargo.lock", "gemfile.lock", ".ds_store",
]);

const SPECIAL_FILENAMES: Record<string, LanguageInfo> = {
  dockerfile: { language: "dockerfile" },
  makefile: { language: "makefile" },
  "cmakelists.txt": { language: "cmake" },
};

export function getLanguageInfo(filePath: string): LanguageInfo | null {
  const lower = filePath.toLowerCase();
  const base = lower.split("/").pop() ?? lower;
  if (IGNORED_FILES.has(base)) return null;
  if (SPECIAL_FILENAMES[base]) return SPECIAL_FILENAMES[base];

  // Match longest suffix first so ".env.example" beats ".example".
  const dotIdx = base.indexOf(".");
  if (dotIdx === -1) return null;
  for (let i = dotIdx; i !== -1; i = base.indexOf(".", i + 1)) {
    const ext = base.slice(i);
    if (IGNORED_EXTENSIONS.has(ext)) return null;
    if (EXTENSION_MAP[ext]) return EXTENSION_MAP[ext];
  }
  return null;
}
