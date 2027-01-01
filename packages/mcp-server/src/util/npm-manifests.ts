/**
 * The npm manifest and lockfile the CLI hands circle-ir as
 * `AnalyzerOptions.dependencyContext.js`: the React 19 gate on a JSX `href`
 * and the js-yaml deserialization gate read the installed major from it.
 * Without it the server and the CLI answer differently for the same flow
 * (cognium-mcp#162).
 *
 * Which files: as `nearestNpmManifests` in the CLI
 * (`packages/cli/src/engine/engine.ts`).
 */

import { existsSync, readFileSync, statSync, type Stats } from 'fs';
import { dirname, join } from 'path';

export interface NpmDependencyContext {
  js: { packageJson?: string; packageLock?: string };
}

/** The paths of the manifests found, each with its stat, for a cheap freshness check. */
export interface NpmManifestFiles {
  packageJson?: { path: string; stats: Stats };
  packageLock?: { path: string; stats: Stats };
}

function fileAt(path: string): { path: string; stats: Stats } | undefined {
  try {
    const stats = statSync(path);
    return stats.isFile() ? { path, stats } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The nearest `package.json` at or above `start`, and the nearest
 * `package-lock.json` / `npm-shrinkwrap.json` at or above that (an npm
 * workspace keeps its one lockfile at the root). Stops at a `.git` entry or
 * the filesystem root. Undefined when neither is found.
 */
export function nearestNpmManifestFiles(start: string): NpmManifestFiles | undefined {
  let dir = start;
  let packageJson: NpmManifestFiles['packageJson'];
  let packageLock: NpmManifestFiles['packageLock'];
  for (let i = 0; i < 20; i++) {
    packageJson ??= fileAt(join(dir, 'package.json'));
    if (packageJson !== undefined) packageLock ??= fileAt(join(dir, 'package-lock.json')) ?? fileAt(join(dir, 'npm-shrinkwrap.json'));
    if (packageLock !== undefined || existsSync(join(dir, '.git'))) break;
    const up = dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  return packageJson !== undefined || packageLock !== undefined ? { packageJson, packageLock } : undefined;
}

/**
 * Changes when either manifest moves, is edited or goes away; `''` when there
 * is none. Path, size and mtime only, so a cache hit reads no file.
 */
export function manifestsKey(files: NpmManifestFiles | undefined): string {
  if (!files) return '';
  const one = (f?: { path: string; stats: Stats }) => (f ? `${f.path}:${f.stats.size}:${f.stats.mtimeMs}` : '-');
  return `${one(files.packageJson)}|${one(files.packageLock)}`;
}

/** The manifests' text, as circle-ir takes it. Undefined when none could be read. */
export function readNpmManifests(files: NpmManifestFiles | undefined): NpmDependencyContext | undefined {
  if (!files) return undefined;
  const read = (f?: { path: string }): string | undefined => {
    if (!f) return undefined;
    try { return readFileSync(f.path, 'utf-8'); } catch { return undefined; }
  };
  const packageJson = read(files.packageJson);
  const packageLock = read(files.packageLock);
  return packageJson !== undefined || packageLock !== undefined ? { js: { packageJson, packageLock } } : undefined;
}

/** `readNpmManifests(nearestNpmManifestFiles(start))`. */
export function nearestNpmManifests(start: string): NpmDependencyContext | undefined {
  return readNpmManifests(nearestNpmManifestFiles(start));
}
