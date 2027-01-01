/**
 * The known subjects of the security conformance suite.
 *
 * Nothing here is vendored: each corpus is fetched at a pinned commit with a
 * sparse, blob-filtered fetch of only the files listed, into a cache directory
 * (`CONFORMANCE_CACHE`, else the OS temp dir). OWASP BenchmarkJava is GPL-2.0
 * and stays out of this MIT repository; the Juliet slice follows it for one
 * fetch path. The TypeScript subject is the e2e fixture already in the repo.
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));

export interface Corpus {
  readonly url: string;
  readonly commit: string;
  readonly files: readonly string[];
  /** Ground truth per file basename: the category's CWE and whether the case is a real vulnerability. */
  readonly truth?: Readonly<Record<string, { cwe: string; vulnerable: boolean }>>;
}

const owaspCase = (n: string) => `src/main/java/org/owasp/benchmark/testcode/BenchmarkTest${n}.java`;

/** expectedresults-1.2.csv at the pinned commit: the first two real and the first safe case of each of the eleven categories. */
const OWASP_TRUTH: Record<string, [cwe: string, vulnerable: boolean]> = {
  '00008': ['CWE-89', true], '00018': ['CWE-89', true], '00052': ['CWE-89', false],
  '00006': ['CWE-78', true], '00007': ['CWE-78', true], '00051': ['CWE-78', false],
  '00013': ['CWE-79', true], '00014': ['CWE-79', true], '00147': ['CWE-79', false],
  '00001': ['CWE-22', true], '00002': ['CWE-22', true], '00063': ['CWE-22', false],
  '00012': ['CWE-90', true], '00021': ['CWE-90', true], '00138': ['CWE-90', false],
  '00207': ['CWE-643', true], '00442': ['CWE-643', true], '00116': ['CWE-643', false],
  '00005': ['CWE-327', true], '00019': ['CWE-327', true], '00054': ['CWE-327', false],
  '00003': ['CWE-328', true], '00029': ['CWE-328', true], '00009': ['CWE-328', false],
  '00023': ['CWE-330', true], '00066': ['CWE-330', true], '00010': ['CWE-330', false],
  '00087': ['CWE-614', true], '00169': ['CWE-614', true], '00016': ['CWE-614', false],
  '00004': ['CWE-501', true], '00031': ['CWE-501', true], '00097': ['CWE-501', false],
};

/**
 * OWASP BenchmarkPython 0.1 (GPL-3.0, fetched at test time like the Java slice):
 * per category of `expectedresults-0.1.csv`, the first two real cases and the
 * first safe one.
 */
const OWASP_PY_TRUTH: Record<string, [cwe: string, vulnerable: boolean]> = {
  '00165': ['CWE-78', true], '00166': ['CWE-78', true], '00350': ['CWE-78', false], // cmdi
  '00074': ['CWE-94', true], '00159': ['CWE-94', true], '00073': ['CWE-94', false], // codeinj
  '00078': ['CWE-502', true], '00164': ['CWE-502', true], '00079': ['CWE-502', false], // deserialization
  '00054': ['CWE-328', true], '00057': ['CWE-328', true], '00055': ['CWE-328', false], // hash
  '00265': ['CWE-90', true], '00266': ['CWE-90', true], '00076': ['CWE-90', false], // ldapi
  '00001': ['CWE-22', true], '00002': ['CWE-22', true], '00004': ['CWE-22', false], // pathtraver
  '00067': ['CWE-601', true], '00068': ['CWE-601', true], '00069': ['CWE-601', false], // redirect
  '00064': ['CWE-614', true], '00065': ['CWE-614', true], '00337': ['CWE-614', false], // securecookie
  '00099': ['CWE-89', true], '00283': ['CWE-89', true], '00011': ['CWE-89', false], // sqli
  '00072': ['CWE-501', true], '00153': ['CWE-501', true], '00070': ['CWE-501', false], // trustbound
  '00025': ['CWE-330', true], '00026': ['CWE-330', true], '00032': ['CWE-330', false], // weakrand
  '00018': ['CWE-643', true], '00019': ['CWE-643', true], '00013': ['CWE-643', false], // xpathi
  '00096': ['CWE-79', true], '00097': ['CWE-79', true], '00082': ['CWE-79', false], // xss
  '00205': ['CWE-611', true], '00294': ['CWE-611', true], '00017': ['CWE-611', false], // xxe
};

export const CORPORA = {
  owasp: {
    url: 'https://github.com/OWASP-Benchmark/BenchmarkJava.git',
    commit: '86d670ff5ef683a73ba81926c7ba69412e77d364',
    // `src/main/resources/benchmark.properties` too: the hash cases load their
    // algorithm from it, and both doors forward it to the engine (cognium-mcp#134).
    files: [...Object.keys(OWASP_TRUTH).map(owaspCase), 'src/main/resources/benchmark.properties'],
    truth: Object.fromEntries(
      Object.entries(OWASP_TRUTH).map(([n, [cwe, vulnerable]]) => [`BenchmarkTest${n}.java`, { cwe, vulnerable }]),
    ),
  },
  juliet: {
    url: 'https://github.com/find-sec-bugs/juliet-test-suite.git',
    commit: 'b2c6df3733e2176fe7097e4784895c6891632b4c',
    // The support classes run each case: `main` -> `mainFromParent` ->
    // `runTest` -> `bad()` / `good()`. Without them nothing reaches a case, and
    // circle-ir 4.31's entry-path gate drops its taint path.
    files: [
      'src/testcasesupport/AbstractTestCase.java',
      'src/testcasesupport/AbstractTestCaseBase.java',
      'src/testcasesupport/AbstractTestCaseServlet.java',
      'src/testcasesupport/AbstractTestCaseServletBase.java',
      'src/testcases/CWE23_Relative_Path_Traversal/CWE23_Relative_Path_Traversal__Environment_01.java',
      'src/testcases/CWE23_Relative_Path_Traversal/CWE23_Relative_Path_Traversal__getParameter_Servlet_01.java',
      'src/testcases/CWE78_OS_Command_Injection/CWE78_OS_Command_Injection__Environment_01.java',
      'src/testcases/CWE78_OS_Command_Injection/CWE78_OS_Command_Injection__getParameter_Servlet_01.java',
      'src/testcases/CWE89_SQL_Injection/s02/CWE89_SQL_Injection__Environment_executeQuery_01.java',
      'src/testcases/CWE89_SQL_Injection/s02/CWE89_SQL_Injection__getParameter_Servlet_executeQuery_01.java',
    ],
  },
  owaspPython: {
    url: 'https://github.com/OWASP-Benchmark/BenchmarkPython.git',
    commit: 'f1291485808b66e20ddb6b01b10dc71b3df8c8ba',
    files: Object.keys(OWASP_PY_TRUTH).map((n) => `testcode/BenchmarkTest${n}.py`),
    truth: Object.fromEntries(
      Object.entries(OWASP_PY_TRUTH).map(([n, [cwe, vulnerable]]) => [`BenchmarkTest${n}.py`, { cwe, vulnerable }]),
    ),
  },
} as const satisfies Record<string, Corpus>;

export type CorpusName = keyof typeof CORPORA;

/** The repository's own small TypeScript project (five files, one SQL injection). */
export const TYPESCRIPT_SUBJECT = realpathSync(resolve(here, '..', 'fixtures', 'e2e', 'typescript'));
/** A synthetic Go service: two handlers that reach a sink, one that does not. */
export const GO_SUBJECT = realpathSync(resolve(here, '..', 'fixtures', 'conformance', 'go-http'));

const git = (cwd: string, args: string[]) =>
  execFileSync('git', args, { cwd, stdio: ['ignore', 'pipe', 'pipe'], timeout: 180_000 });

/** Fetch the corpus at its pinned commit (once per cache) and return its root as a real path. */
export function materialize(name: CorpusName): string {
  const c: Corpus = CORPORA[name];
  const cache = process.env.CONFORMANCE_CACHE ?? join(tmpdir(), 'cognium-conformance');
  const dir = join(cache, `${name}-${c.commit.slice(0, 12)}`);
  // The marker lives in .git, so a scan of the root never sees it. It records
  // the commit and the exact file list: a cache fetched for another list (a
  // file added or dropped at the same commit) is fetched again, so the suite
  // never runs on a subject with a file missing or a file too many.
  const done = join(dir, '.git', 'conformance-ready');
  const want = `${JSON.stringify({ commit: c.commit, files: [...c.files].sort() })}\n`;
  const fresh =
    existsSync(done) && readFileSync(done, 'utf8') === want && c.files.every((f) => existsSync(join(dir, f)));
  if (!fresh) {
    rmSync(dir, { recursive: true, force: true });
    mkdirSync(dir, { recursive: true });
    git(dir, ['init', '-q']);
    git(dir, ['remote', 'add', 'origin', c.url]);
    git(dir, ['sparse-checkout', 'set', '--no-cone', ...c.files.map((f) => `/${f}`)]);
    git(dir, ['fetch', '-q', '--depth', '1', '--filter=blob:none', 'origin', c.commit]);
    git(dir, ['checkout', '-q', 'FETCH_HEAD']);
    for (const f of c.files) {
      if (!existsSync(join(dir, f))) throw new Error(`${name}: ${f} is missing at ${c.commit}`);
    }
    writeFileSync(done, want);
  }
  return realpathSync(dir);
}
