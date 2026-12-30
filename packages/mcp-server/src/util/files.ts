/**
 * File collection + language detection utilities.
 *
 * A small standalone reimplementation so the MCP server does not depend on
 * the CLI package. Mirrors the extension → language mapping from
 * `packages/cli/src/cli.ts`.
 */

import { statSync, readdirSync, readFileSync } from 'fs';
import { extname, join, resolve } from 'path';
import type { SupportedLanguage } from 'circle-ir';

const LANG_MAP: Record<string, SupportedLanguage> = {
  '.java': 'java',
  '.js': 'javascript',
  '.jsx': 'javascript',
  '.mjs': 'javascript',
  '.cjs': 'javascript',
  '.ts': 'typescript',
  '.tsx': 'typescript',
  '.py': 'python',
  '.go': 'go',
  '.rs': 'rust',
  '.sh': 'bash',
  '.bash': 'bash',
  '.html': 'html',
  '.htm': 'html',
};

/**
 * Directories skipped during recursive collection.
 *
 * Exported because a navigation answer has to state its own denominator: a
 * caller told "3 callers" is entitled to know that `node_modules` and `dist`
 * were never looked in. The list is the single source for both the walk and
 * the `scope.excluded` the answer carries.
 */
export const SKIPPED_DIRECTORIES: readonly string[] = [
  'node_modules',
  '.git',
  'dist',
  'build',
  'coverage',
  '.next',
  '.nuxt',
  'target',
  '__pycache__',
  '.venv',
  'venv',
  '.tox',
  '.pytest_cache',
];

const SKIP_DIRS = new Set(SKIPPED_DIRECTORIES);

export function detectLanguage(filePath: string): SupportedLanguage | null {
  const ext = extname(filePath).toLowerCase();
  return LANG_MAP[ext] ?? null;
}

export interface CollectedFile {
  filePath: string;
  language: SupportedLanguage;
  code: string;
  mtimeMs: number;
}

export interface CollectOptions {
  /** Restrict to a single language, e.g. 'java'. */
  language?: SupportedLanguage;
  /** Absolute max number of files to collect (safety cap). */
  maxFiles?: number;
  /** Filled by `indexMtimes` with what the walk left out: folders it could not read, the file limit. */
  missed?: string[];
}

/**
 * Recursively collect source files under `root`. Skips hidden dirs,
 * `node_modules`, build outputs, and language-mismatched files.
 */
export function collectFiles(root: string, opts: CollectOptions = {}): CollectedFile[] {
  const absRoot = resolve(root);
  const out: CollectedFile[] = [];
  const maxFiles = opts.maxFiles ?? 10_000;

  const st = statSync(absRoot);
  if (st.isFile()) {
    const lang = detectLanguage(absRoot);
    if (lang && (!opts.language || lang === opts.language)) {
      out.push({
        filePath: absRoot,
        language: lang,
        code: readFileSync(absRoot, 'utf8'),
        mtimeMs: st.mtimeMs,
      });
    }
    return out;
  }

  const stack: string[] = [absRoot];
  while (stack.length > 0 && out.length < maxFiles) {
    const dir = stack.pop()!;
    let entries: import('fs').Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.') && entry.name !== '.') continue;
      if (SKIP_DIRS.has(entry.name)) continue;
      const p = join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(p);
      } else if (entry.isFile()) {
        const lang = detectLanguage(p);
        if (!lang) continue;
        if (opts.language && lang !== opts.language) continue;
        let stf: import('fs').Stats;
        try {
          stf = statSync(p);
        } catch {
          continue;
        }
        try {
          out.push({
            filePath: p,
            language: lang,
            code: readFileSync(p, 'utf8'),
            mtimeMs: stf.mtimeMs,
          });
        } catch {
          // unreadable — skip
        }
        if (out.length >= maxFiles) break;
      }
    }
  }
  return out;
}

/** What one walk over a tree finds: source files and resource files, path → mtime. */
export interface TreeMtimes {
  sources: Map<string, number>;
  resources: Map<string, number>;
}

/**
 * Cheap mtime index used for cache invalidation. Same walking logic as
 * `collectFiles` but skips reading file contents.
 */
export function indexMtimes(root: string, opts: CollectOptions = {}): Map<string, number> {
  return walkMtimes(root, opts, false).sources;
}

/**
 * The source index and the resource index from one walk. A cache hit checks
 * both, and on a large tree a second walk was about a third of the call
 * (cognium-mcp#137).
 */
export function indexTreeMtimes(root: string, opts: CollectOptions = {}): TreeMtimes {
  return walkMtimes(root, opts, true);
}

/**
 * `maxFiles` and `language` limit source files only: with `withResources` the
 * walk goes on past a full source index, as `collectResources` has no cap.
 */
function walkMtimes(root: string, opts: CollectOptions, withResources: boolean): TreeMtimes {
  const absRoot = resolve(root);
  const sources = new Map<string, number>();
  const resources = new Map<string, number>();
  const out: TreeMtimes = { sources, resources };
  const maxFiles = opts.maxFiles ?? 10_000;

  let st: import('fs').Stats;
  try {
    st = statSync(absRoot);
  } catch {
    return out;
  }

  if (st.isFile()) {
    if (detectLanguage(absRoot)) sources.set(absRoot, st.mtimeMs);
    return out;
  }

  let full = false;
  const stack: string[] = [absRoot];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    let entries: import('fs').Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      // Past the file limit only resources are looked for: the limit is what was missed.
      if (!full) opts.missed?.push(`folder could not be read: ${dir}`);
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (SKIP_DIRS.has(entry.name)) continue;
      if (entry.isDirectory()) {
        stack.push(join(dir, entry.name));
      } else if (entry.isFile()) {
        const lang = detectLanguage(entry.name);
        if (lang) {
          if (full || (opts.language && lang !== opts.language)) continue;
          if (sources.size >= maxFiles) {
            opts.missed?.push(`file limit reached: only the first ${maxFiles} files were read`);
            if (!withResources) return out;
            full = true;
            continue;
          }
        } else if (!withResources || !RESOURCE_FILE.test(entry.name)) {
          continue;
        }
        const p = join(dir, entry.name);
        try {
          const stf = statSync(p);
          if (lang) sources.set(p, stf.mtimeMs);
          else if (stf.size <= MAX_RESOURCE_BYTES) resources.set(p, stf.mtimeMs);
        } catch {
          // gone or unreadable: skip
        }
      }
    }
  }
  return out;
}

export function mtimesEqual(a: Map<string, number>, b: Map<string, number>): boolean {
  if (a.size !== b.size) return false;
  for (const [k, v] of a) {
    if (b.get(k) !== v) return false;
  }
  return true;
}

/**
 * Resource files the CLI forwards to circle-ir as `AnalyzerOptions.resources`
 * (`*.properties`, read by passes that resolve a config-held value, #591; and
 * `*.plist`, scanned for credentials, #1311). The server forwards the same
 * set, so `scan` and `cognium scan` give one answer on the same tree
 * (cognium-mcp#134). Directory roots only, as in the CLI.
 */
const RESOURCE_FILE = /\.(?:properties|plist)$/i;
/** A resource file larger than this is ignored, as in the CLI. */
const MAX_RESOURCE_BYTES = 1_000_000;

function walkResources(root: string, visit: (path: string, st: import('fs').Stats) => void): void {
  const absRoot = resolve(root);
  let st: import('fs').Stats;
  try {
    st = statSync(absRoot);
  } catch {
    return;
  }
  if (!st.isDirectory()) return;
  const stack: string[] = [absRoot];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    let entries: import('fs').Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('.')) continue;
      if (SKIP_DIRS.has(entry.name)) continue;
      const p = join(dir, entry.name);
      if (entry.isDirectory()) {
        stack.push(p);
      } else if (entry.isFile() && RESOURCE_FILE.test(entry.name)) {
        let stf: import('fs').Stats;
        try {
          stf = statSync(p);
        } catch {
          continue;
        }
        if (stf.size > MAX_RESOURCE_BYTES) continue;
        visit(p, stf);
      }
    }
  }
}

/** The root's resource files, path → text, for `AnalyzerOptions.resources`. */
export function collectResources(root: string): Map<string, string> {
  const out = new Map<string, string>();
  walkResources(root, (p) => {
    try {
      out.set(p, readFileSync(p, 'utf8'));
    } catch {
      // unreadable — skip
    }
  });
  return out;
}

/** The root's resource files, path → mtime, so an edit to one invalidates a cached analysis. */
export function indexResourceMtimes(root: string): Map<string, number> {
  return indexTreeMtimes(root).resources;
}
