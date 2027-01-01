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
import { fileInside, pathInside } from '../roots.js';

export interface NpmDependencyContext {
  js: { packageJson?: string; packageLock?: string };
}

/** The paths of the manifests found, each with its stat, for a cheap freshness check. */
export interface NpmManifestFiles {
  packageJson?: { path: string; stats: Stats };
  packageLock?: { path: string; stats: Stats };
}

/**
 * The file at `path` with its stat. With a `bound` (a real path), only a
 * regular file whose real path lies inside it, read as that real path: a
 * symlink that leads out of the bound reads as no file (`fileInside`).
 */
function fileAt(path: string, bound?: string): { path: string; stats: Stats } | undefined {
  try {
    const real = bound === undefined ? path : fileInside(bound, path);
    if (real === undefined) return undefined;
    const stats = statSync(real);
    return stats.isFile() ? { path: real, stats } : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The nearest `package.json` at or above `start`, and the nearest
 * `package-lock.json` / `npm-shrinkwrap.json` at or above that (an npm
 * workspace keeps its one lockfile at the root). Stops at a `.git` entry or
 * the filesystem root. Undefined when neither is found.
 *
 * `bound`, a real path, is the highest folder it may read (the allowed root
 * of a confined call that holds `start`): it climbs no higher, and it reads a
 * manifest only when its real path lies inside `bound`. Without one it walks
 * as the CLI does.
 */
export function nearestNpmManifestFiles(start: string, bound?: string): NpmManifestFiles | undefined {
  if (bound !== undefined && pathInside(bound, start) === undefined) return undefined;
  let dir = start;
  let packageJson: NpmManifestFiles['packageJson'];
  let packageLock: NpmManifestFiles['packageLock'];
  for (let i = 0; i < 20; i++) {
    packageJson ??= fileAt(join(dir, 'package.json'), bound);
    if (packageJson !== undefined) packageLock ??= fileAt(join(dir, 'package-lock.json'), bound) ?? fileAt(join(dir, 'npm-shrinkwrap.json'), bound);
    if (packageLock !== undefined || existsSync(join(dir, '.git'))) break;
    const up = dirname(dir);
    if (up === dir) break;
    if (bound !== undefined && pathInside(bound, up) === undefined) break;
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

/** `readNpmManifests(nearestNpmManifestFiles(start, bound))`. */
export function nearestNpmManifests(start: string, bound?: string): NpmDependencyContext | undefined {
  return readNpmManifests(nearestNpmManifestFiles(start, bound));
}
