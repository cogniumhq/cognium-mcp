/**
 * Which files of a scanned project are not its product: tests, helper scripts
 * and development settings. `scan` reports their findings after the others and
 * as low (`--single-list` turns that off). In doubt a file is product, because
 * a real finding shown as low is worse than a wrong one shown as high.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { basename, extname, join, relative, sep } from 'node:path';
import type { TaintPath } from 'circle-ir';
import { helperScripts } from './helper-scripts.js';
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
const TEST_FOLDERS = new Set(['__tests__', '__mocks__', 'testdata']);
/** So do these, except where a folder is part of an address: `app/api/test/route.ts` serves `/api/test`. */
const TEST_OR_ADDRESS = new Set(['test', 'tests']);
/** Folders that hold tests at the root of the project or of a package in it. Inside the code, `e2e` is also end-to-end encryption. */
const ROOT_TEST_FOLDERS = new Set(['spec', 'specs', 'integration-tests', 'integration_tests', 'e2e', 'cypress']);
/** Folders whose files are addresses, by framework: Next.js, Nuxt, SvelteKit, Astro, Remix. */
const ADDRESS_FOLDERS = new Set(['pages', 'routes', 'api']);
const PAGE_FILE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|php)$/;
/** In the `app/` folder of Next.js only these files make an address. */
const APP_ROUTER_FILE = /^(?:route|page|layout|template|default)\.[jt]sx?$/;
/** Parts of an application by their framework's own naming, as in `src/modules/tests/tests.controller.ts`. */
const APPLICATION_FILE = /\.(?:controller|resolver|gateway|service|module)\.[jt]s$/;
const TEST_FILES = [
  /\.(?:test|spec|e2e)\.[cm]?[jt]sx?$/,
  /^conftest\.py$/,
  /_test\.go$/,
  /_spec\.rb$/,
];
/** Named like a test, but `test_result.py` can be a model and `tests.rs` a page: the text decides. */
const MAYBE_TESTS: Array<[RegExp, RegExp]> = [
  [/^(?:test_.*|.*_tests?)\.py$/, /^[ \t]*(?:async\s+)?def\s+test|^[ \t]*class\s+\w*Test|\b(?:unittest|pytest)\b/m],
  [/(?:_test|^tests)\.rs$/, /#\[(?:[\w:]+::)?test\b|#!?\[cfg\(test\)\]|\bproptest!|#\[rstest/],
];
/** Named like a test class. Only counts outside `src/main`. */
const TEST_CLASSES = /(?:[a-z0-9]Tests?\.(?:java|cs)|[a-z0-9]IT\.java)$/;
const DEV_SETTINGS = [
  /(?:^|\/)(?:settings|config)\/(?:dev|develop|development|test|testing)\.[a-z]+$/,
  /(?:^|\/)settings_(?:dev|development|test)\.py$/,
  /(?:^|\/)webpack\.dev\.[cm]?[jt]s$/,
];
const MANIFESTS = ['package.json', 'pyproject.toml', 'setup.py', 'setup.cfg', 'go.mod', 'Cargo.toml', 'pom.xml', 'build.gradle', 'build.gradle.kts', 'composer.json', 'Gemfile', 'requirements.txt'];
const JVM_BUILDS = ['pom.xml', 'build.gradle', 'build.gradle.kts'];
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

/** Sorts the files of the project in `root` into areas; undefined means product. */
export class FileAreas {
  private readonly known = new Map<string, boolean>();
  private helpers: Set<string> | undefined;

  constructor(private readonly root: string) {}

  of(file: string): FileArea | undefined {
    const rel = relative(this.root, file).split(sep).join('/');
    if (rel === '' || rel.startsWith('../')) return undefined;
    if (this.isTest(rel)) return 'test';
    if (/(?:^|\/)src\/main\//.test(rel)) return undefined;
    if (DEV_SETTINGS.some(p => p.test(rel))) return 'dev-settings';
    if (!this.mayBeHelper(rel)) return undefined;
    this.helpers ??= helperScripts(this.root, { isCandidate: f => !this.isTest(f) && this.mayBeHelper(f), isTest: f => this.isTest(f) });
    return this.helpers.has(rel) ? 'helper-script' : undefined;
  }

  private isTest(rel: string): boolean {
    const folders = rel.split('/');
    const name = folders.pop() as string;
    // Maven and Gradle: `src/main` is the product, whatever a package in it is called.
    const main = folders.findIndex((f, i) => f === 'src' && folders[i + 1] === 'main');
    const judged = main < 0 ? folders : folders.slice(0, main);
    if (judged.some((_, i) => this.isTestFolder(judged, i, name))) return true;
    if (main >= 0) return false;
    if (TEST_FILES.some(p => p.test(name)) || TEST_CLASSES.test(name)) return true;
    const maybe = MAYBE_TESTS.find(([p]) => p.test(name));
    return maybe !== undefined && maybe[1].test(read(join(this.root, rel)));
  }

  private isTestFolder(folders: readonly string[], i: number, name: string): boolean {
    const f = folders[i];
    const above = folders.slice(0, i);
    if (TEST_FOLDERS.has(f) || /\.(?:Unit|Integration)?Tests?$/.test(f)) return true;
    if (ROOT_TEST_FOLDERS.has(f)) return this.has(above, MANIFESTS);
    if (f === 'src') {
      const kind = folders[i + 1] ?? '';
      // `src/it` is also the Italian part of a site.
      return /^(?:integrationTest|testFixtures|androidTest)$/.test(kind) || (kind === 'it' && this.has(above, JVM_BUILDS));
    }
    if (!TEST_OR_ADDRESS.has(f)) return false;
    if (above.length === 0 || this.has(above, MANIFESTS)) return true;
    if (APPLICATION_FILE.test(name)) return false;
    if (above.some(a => ADDRESS_FOLDERS.has(a)) && PAGE_FILE.test(name)) return false;
    return !(above.includes('app') && this.servesAddresses(folders.slice(0, i + 1)));
  }

  /** A `route.ts` or `page.tsx` in or below the folder. */
  private servesAddresses(folders: readonly string[]): boolean {
    const dir = join(this.root, ...folders);
    return this.remember(`address ${dir}`, () => {
      try {
        return readdirSync(dir, { recursive: true }).some(f => APP_ROUTER_FILE.test(basename(String(f))));
      } catch {
        return true;
      }
    });
  }

  /** In `scripts/` beside a manifest, and of a kind that runs on a machine rather than in a page. */
  private mayBeHelper(rel: string): boolean {
    const folders = rel.split('/');
    const ending = extname(folders.pop() as string);
    if (!HELPER_ENDINGS.has(ending) && !NODE_ENDINGS.has(ending)) return false;
    if (!folders.some((f, i) => (f === 'scripts' || f === 'script') && this.has(folders.slice(0, i), MANIFESTS))) return false;
    return HELPER_ENDINGS.has(ending) || RUNS_IN_NODE.test(read(join(this.root, rel)));
  }

  private has(folders: readonly string[], manifests: readonly string[]): boolean {
    const dir = join(this.root, ...folders);
    return this.remember(`${manifests.length} ${dir}`, () => manifests.some(m => existsSync(join(dir, m))));
  }

  private remember(key: string, find: () => boolean): boolean {
    let known = this.known.get(key);
    if (known === undefined) this.known.set(key, known = find());
    return known;
  }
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
