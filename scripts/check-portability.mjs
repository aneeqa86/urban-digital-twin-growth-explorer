#!/usr/bin/env node
// Portability guard: fails if org hostnames, item IDs, hosted service URLs or API keys are
// hard-coded anywhere outside .env.example and the docs. Run by `npm run check:portability`,
// by CI, and by tests/portability.test.ts.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { extname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const RULES = [
  { name: "org hostname", pattern: /\b[a-z0-9-]+\.maps\.arcgis\.com\b/gi },
  { name: "hosted service URL", pattern: /\b(?:services|tiles|tiledimageservices|featureservices)\d*\.arcgis\.com\b/gi },
  { name: "32-character item ID", pattern: /(?<![0-9a-z])[0-9a-f]{32}(?![0-9a-z])/gi },
  { name: "API key", pattern: /\bAAP[KT][A-Za-z0-9_\-.]{20,}/g },
];

const SCANNED_EXTENSIONS = new Set([".ts", ".js", ".mjs", ".cjs", ".json", ".html", ".css", ".py", ".yml", ".yaml", ".toml"]);
const IGNORED_DIRS = new Set(["node_modules", "dist", "coverage", ".git", "docs", "data", "__pycache__", ".venv", "venv"]);
const IGNORED_FILES = new Set([".env.example", "package-lock.json", "content-manifest.example.json"]);

/** Returns every violation in the given text. Pure, so it can be unit-tested. */
export function findViolations(text, file = "<text>") {
  const out = [];
  const lines = text.split(/\r?\n/);
  lines.forEach((line, index) => {
    for (const rule of RULES) {
      rule.pattern.lastIndex = 0;
      for (const match of line.matchAll(rule.pattern)) {
        out.push({ file, line: index + 1, rule: rule.name, match: match[0] });
      }
    }
  });
  return out;
}

function walk(dir, root, files) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const rel = relative(root, full);
    const st = statSync(full);
    if (st.isDirectory()) {
      if (!IGNORED_DIRS.has(entry)) walk(full, root, files);
      continue;
    }
    if (IGNORED_FILES.has(entry) || entry.startsWith(".env")) continue;
    if (!SCANNED_EXTENSIONS.has(extname(entry))) continue;
    files.push(rel.split(sep).join("/"));
  }
  return files;
}

/** Files git would commit (tracked + untracked, minus .gitignore). Falls back to a directory walk. */
function candidateFiles(root) {
  try {
    const out = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    });
    return out
      .split("\0")
      .filter(Boolean)
      .filter((file) => {
        const parts = file.split("/");
        const name = parts[parts.length - 1];
        if (parts.some((p) => IGNORED_DIRS.has(p))) return false;
        if (IGNORED_FILES.has(name) || name.startsWith(".env")) return false;
        return SCANNED_EXTENSIONS.has(extname(name)) && existsSync(join(root, file));
      });
  } catch {
    return walk(root, root, []);
  }
}

export function scanRepository(root) {
  const violations = [];
  for (const file of candidateFiles(root)) {
    violations.push(...findViolations(readFileSync(join(root, file), "utf8"), file));
  }
  return violations;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const root = fileURLToPath(new URL("..", import.meta.url));
  const violations = scanRepository(root);
  if (violations.length) {
    console.error("Portability check failed. Move these values into env vars (.env.example):");
    for (const v of violations) console.error(`  ${v.file}:${v.line}  ${v.rule}: ${v.match}`);
    process.exit(1);
  }
  console.log("Portability check passed: no hard-coded org URLs, item IDs, service URLs or API keys.");
}
