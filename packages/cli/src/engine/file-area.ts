/**
 * Which files of a scanned project are not its product: tests, helper scripts
 * and development settings. `scan` reports their findings after the others and
 * as low (`--single-list` turns that off). In doubt a file is product, because
 * a real finding shown as low is worse than a wrong one shown as high.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { extname, join, relative, sep } from 'node:path';
import type { TaintPath } from 'circle-ir';
import { SINK_SEVERITY, type CrossFileData, type ScanResult } from './formatters.js';

export type FileArea = 'test' | 'helper-script' | 'dev-settings';

/** What `lowerOutsideProduct` adds to a cross-file path; other paths take their sink's severity. */
export interface PathArea {
  area?: FileArea;
  severity?: string;
  original_severity?: string;
}

/** The severity a cross-file path is reported with. */
export function pathSeverity(p: TaintPath & PathArea): string {
  return p.severity ?? SINK_SEVERITY[p.sink.type] ?? 'high';
}

/** Folders that hold tests wherever they stand. */
const TEST_FOLDERS = new Set(['test', 'tests', '__tests__', '__mocks__', 'testdata', 'e2e', 'cypress']);
/** Folders that hold tests at the root of the project or of a package in it. */
const ROOT_TEST_FOLDERS = new Set(['spec', 'specs', 'integration-tests', 'integration_tests']);
const TEST_FILES = [
  /\.(?:test|spec|e2e)\.[cm]?[jt]sx?$/,
  /^(?:test_.*|.*_tests?|conftest)\.py$/,
  /_test\.(?:go|rs)$/,
  /^tests\.rs$/,
  /_spec\.rb$/,
];
/** Named like a test class. Only counts outside `src/main`. */
const TEST_CLASSES = /(?:[a-z0-9]Tests?\.(?:java|cs)|[a-z0-9]IT\.java)$/;
const DEV_SETTINGS = [
  /(?:^|\/)(?:settings|config)\/(?:dev|develop|development|test|testing)\.[a-z]+$/,
  /(?:^|\/)settings_(?:dev|development|test)\.py$/,
  /(?:^|\/)(?:dev-server|webpack\.dev)\.[cm]?[jt]s$/,
];
const MANIFESTS = ['package.json', 'pyproject.toml', 'setup.py', 'setup.cfg', 'go.mod', 'Cargo.toml', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'composer.json', 'Gemfile', 'requirements.txt', '.git'];
/** A `scripts/*.js` file that Node runs, as opposed to one a web page loads. */
const RUNS_IN_NODE = /^#!.*\bnode\b|(?:\bfrom\s*|\bimport\s*|\brequire\(\s*)['"](?:node:[a-z_/]+|fs|fs\/promises|path|child_process|os)['"]/;
const HELPER_ENDINGS = new Set(['.sh', '.bash', '.py']);
const NODE_ENDINGS = new Set(['.js', '.mjs', '.cjs', '.ts', '.mts', '.cts']);

function read(path: string): string {
  try {
    return readFileSync(path, 'utf-8');
  } catch {
    return '';
  }
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Sorts the files of the project in `root` into areas; undefined means product. */
export class FileAreas {
  private readonly packageRoots = new Map<string, boolean>();
  private readonly shippedText = new Map<string, string>();

  constructor(private readonly root: string) {}

  of(file: string): FileArea | undefined {
    const rel = relative(this.root, file).split(sep).join('/');
    if (rel === '' || rel.startsWith('../')) return undefined;
    const folders = rel.split('/');
    const name = folders.pop() as string;
    // Maven and Gradle: `src/main` is the product, whatever a package in it is called.
    const main = folders.findIndex((f, i) => f === 'src' && folders[i + 1] === 'main');
    const judged = main < 0 ? folders : folders.slice(0, main);
    if (this.isTest(judged, name, main >= 0)) return 'test';
    if (main >= 0) return undefined;
    if (DEV_SETTINGS.some(p => p.test(rel))) return 'dev-settings';
    return this.isHelperScript(folders, file, name) ? 'helper-script' : undefined;
  }

  private isTest(folders: readonly string[], name: string, inMain: boolean): boolean {
    if (folders.some((f, i) =>
      TEST_FOLDERS.has(f)
      || /\.(?:Unit|Integration)?Tests?$/.test(f)
      || (f === 'src' && /^(?:it|integrationTest|testFixtures|androidTest)$/.test(folders[i + 1] ?? ''))
      || (ROOT_TEST_FOLDERS.has(f) && this.isPackageRoot(folders.slice(0, i))))) return true;
    return !inMain && (TEST_FILES.some(p => p.test(name)) || TEST_CLASSES.test(name));
  }

  /** In `scripts/` beside a manifest, run by hand or by the build, and not shipped. */
  private isHelperScript(folders: readonly string[], file: string, name: string): boolean {
    const at = folders.findIndex((f, i) => (f === 'scripts' || f === 'script') && this.isPackageRoot(folders.slice(0, i)));
    if (at < 0) return false;
    const ending = extname(name);
    if (!HELPER_ENDINGS.has(ending) && !(NODE_ENDINGS.has(ending) && RUNS_IN_NODE.test(read(file)))) return false;
    const home = folders.slice(0, at);
    return !this.isShipped(home, folders[at], [...folders.slice(at), name].join('/'))
      && !(at > 0 && this.isShipped([], [...home, folders[at]].join('/'), [...folders, name].join('/')));
  }

  private isPackageRoot(folders: readonly string[]): boolean {
    const dir = join(this.root, ...folders);
    let known = this.packageRoots.get(dir);
    if (known === undefined) {
      known = MANIFESTS.some(m => existsSync(join(dir, m)));
      this.packageRoots.set(dir, known);
    }
    return known;
  }

  /** Named by an image build or by the package's own list of what it installs. */
  private isShipped(home: readonly string[], folder: string, path: string): boolean {
    const dir = join(this.root, ...home);
    let text = this.shippedText.get(dir);
    if (text === undefined) {
      text = shippedBy(dir);
      this.shippedText.set(dir, text);
    }
    if (text === '') return false;
    if (new RegExp(`(?<![\\w-])${escapeRegExp(path)}(?![\\w./-])`).test(text)) return true;
    // Or a folder on the way to it: `COPY scripts/ /app/`, `"files": ["scripts"]`, `scripts/*.sh`.
    let way = folder;
    for (const step of ['', ...path.slice(folder.length + 1).split('/').slice(0, -1)]) {
      if (step !== '') way = `${way}/${step}`;
      const w = escapeRegExp(way);
      if (new RegExp(`^\\s*(?:COPY|ADD)\\s(?:.*[\\s"'./])?${w}/?(?=[\\s"'])|["'](?:\\./)?${w}/?["']|(?<![\\w-])${w}/[\\w.-]*\\*`, 'im').test(text)) return true;
    }
    return false;
  }
}

/** What says which files of `dir` go to users, into an image or run where it is installed. */
function shippedBy(dir: string): string {
  const parts = [read(join(dir, 'setup.py')), read(join(dir, 'setup.cfg')), read(join(dir, 'pyproject.toml'))];
  try {
    const pkg = JSON.parse(read(join(dir, 'package.json')) || '{}') as Record<string, unknown>;
    const run = (pkg.scripts ?? {}) as Record<string, unknown>;
    parts.push(JSON.stringify([pkg.bin, pkg.main, pkg.exports, pkg.files, run.start, run.preinstall, run.install, run.postinstall]));
  } catch { /* not a readable manifest: it names nothing */ }
  const isImage = (n: string): boolean => /(?:^|[.-])(?:Docker|Container)file(?:[.-]|$)/i.test(n);
  const images = (folder: string, deeper: boolean): void => {
    let entries;
    try {
      entries = readdirSync(folder, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isFile() && (isImage(e.name) || e.name === 'Procfile')) parts.push(imageSteps(read(join(folder, e.name))));
      else if (deeper && e.isDirectory() && !e.name.startsWith('.') && e.name !== 'node_modules') images(join(folder, e.name), false);
    }
  };
  images(dir, true);
  return parts.filter(Boolean).join('\n');
}

/** Without comment lines, which run nothing. */
function imageSteps(text: string): string {
  return text.split('\n').filter(l => !l.trimStart().startsWith('#')).join('\n');
}

/** A password or key is as real in a test as anywhere: it keeps its severity. */
const CREDENTIAL_CWES = new Set(['CWE-798', 'CWE-321', 'CWE-259']);

/** Marks the findings outside the product, and lowers them to `low` unless they are credentials. */
export function lowerOutsideProduct(results: readonly ScanResult[], crossFileData: CrossFileData | undefined, areas: FileAreas): void {
  for (const r of results) {
    if (r.vulnerabilities.length === 0) continue;
    const area = areas.of(r.file);
    if (!area) continue;
    for (const v of r.vulnerabilities) {
      // A value that enters in the product and ends in a test helper stays a finding of the product.
      if (v.source && v.source.file !== r.file && !areas.of(v.source.file)) continue;
      v.area = area;
      if (v.severity === 'low' || CREDENTIAL_CWES.has(v.cwe ?? '')) continue;
      v.original_severity = v.severity;
      v.severity = 'low';
    }
  }
  if (!crossFileData) return;
  crossFileData.taintPaths = crossFileData.taintPaths.map(p => {
    const area = areas.of(p.sink.file);
    if (!area || !areas.of(p.source.file)) return p;
    return { ...p, area, severity: 'low', original_severity: pathSeverity(p) };
  });
}

/** Findings in the report whose file is not product. */
export function outsideProductCount(results: readonly ScanResult[], crossFileData: CrossFileData | undefined): number {
  return results.reduce((n, r) => n + r.vulnerabilities.filter(v => v.area).length, 0)
    + (crossFileData?.taintPaths.filter(p => p.area).length ?? 0);
}
