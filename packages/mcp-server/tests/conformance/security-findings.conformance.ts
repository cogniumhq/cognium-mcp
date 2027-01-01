/**
 * Security findings conformance: the MCP server against the engine CLI.
 *
 * For each known subject (an OWASP BenchmarkJava slice, a Juliet Java slice,
 * the repository's small TypeScript project, an OWASP BenchmarkPython slice)
 * the server is spawned over stdio,
 * the way a client runs it, and the `cognium` CLI scans the same tree. Each
 * findings tool must agree with the CLI's own report for the same subject on
 * the same engine:
 *
 *   scan                  the finding set (file, line, rule) equals the CLI's;
 *   taint_paths           the CLI's cross-file taint paths, at the same sinks;
 *   list_reachable_sinks  every taint sink is listed: the CLI's taint findings and the server's flows;
 *   explain_finding       every scan finding explains to itself;
 *   find_similar          what it returns shares the finding's rule;
 *   list_entry_points /   the summary's count is the list's count;
 *   attack_surface_summary
 *   check_sanitizer       the catalog answers a known sanitizer and a known non-sanitizer.
 *
 * On both OWASP slices the OWASP scorecard rule (a case is flagged when a
 * finding in its file carries the category's CWE) must give the same verdict
 * per case through both doors, and the real and safe cases flagged are pinned.
 *
 * On the Juliet slice, at method level: every case has a taint path whose
 * sink is in its bad() method and none in a good*() method, through both doors.
 *
 * Which server and CLI: the built workspace by default. `CONFORMANCE_SERVER`
 * and `CONFORMANCE_CLI` take a command line instead, e.g.
 * `npx -y @cognium/mcp-server@1.2.0` and `npx -y cognium@5.3.0` (the pair
 * released together on circle-ir 4.29.0).
 *
 * Run: `npm run test:conformance -w packages/mcp-server` (fetches the corpora).
 */

import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { CORPORA, GO_SUBJECT, TYPESCRIPT_SUBJECT, materialize, type CorpusName } from './corpora.js';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, '..', '..');
const SERVER_BIN = resolve(pkgRoot, 'dist/bin.js');
const CLI_BIN = resolve(pkgRoot, '..', 'cli', 'dist', 'bin.js');
const CALL_TIMEOUT_MS = 120_000;

function command(envVar: string, bin: string): { command: string; args: string[] } {
  const custom = process.env[envVar]?.trim();
  if (custom) {
    const [cmd, ...args] = custom.split(/\s+/);
    return { command: cmd, args };
  }
  if (!existsSync(bin)) throw new Error(`${bin} is missing: run \`npm run build\` at the repository root first`);
  return { command: process.execPath, args: [bin] };
}

interface CliVuln { type: string; line: number; cwe?: string; rule_id?: string; source?: { file?: string; line: number } }
interface CliReport {
  version: string;
  results: Array<{ file: string; vulnerabilities: CliVuln[] }>;
}

function cliScan(root: string): CliReport {
  const { command: cmd, args } = command('CONFORMANCE_CLI', CLI_BIN);
  const r = spawnSync(cmd, [...args, 'scan', root, '-f', 'json', '-q'], {
    encoding: 'utf8',
    env: { ...process.env, COGNIUM_CLI_MODULES: 'none', NO_COLOR: '1' },
    maxBuffer: 256 * 1024 * 1024,
    timeout: 600_000,
  });
  // 0: no findings; 1: findings. Anything else is a failed run.
  if (r.status !== 0 && r.status !== 1) throw new Error(`cognium scan exited ${r.status}: ${r.stderr}`);
  return JSON.parse(r.stdout) as CliReport;
}

interface Session { client: Client; close: () => Promise<void> }

async function connect(roots: readonly string[]): Promise<Session> {
  const { command: cmd, args } = command('CONFORMANCE_SERVER', SERVER_BIN);
  const transport = new StdioClientTransport({
    command: cmd,
    args,
    env: {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? tmpdir(),
      // The floor state: no licence, no optional module.
      COGNIUM_CONFIG_DIR: '/nonexistent/cognium-conformance',
      COGNIUM_MCP_MODULES: 'none',
      ...(process.env.npm_config_cache ? { npm_config_cache: process.env.npm_config_cache } : {}),
    },
    stderr: 'pipe',
  });
  const client = new Client({ name: 'cognium-conformance', version: '0' }, { capabilities: { roots: {} } });
  const listed = roots.map((p, i) => ({ uri: pathToFileURL(p).href, name: `root-${i}` }));
  client.setRequestHandler('roots/list', async () => ({ roots: listed }));
  await client.connect(transport);
  return { client, close: () => client.close() };
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Answer = Record<string, any>;

async function call(s: Session, name: string, args: Record<string, unknown>): Promise<Answer> {
  const r = (await s.client.callTool({ name, arguments: args }, { timeout: CALL_TIMEOUT_MS })) as {
    isError?: boolean;
    structuredContent?: Answer;
    content: Array<{ type: string; text?: string }>;
  };
  const text = r.content.map((c) => c.text ?? '').join('');
  expect(r.isError, `${name} ${JSON.stringify(args)}: ${text}`).toBeFalsy();
  return r.structuredContent ?? (JSON.parse(text) as Answer);
}

const key = (file: string, line: number, rule: string) => `${file}|${line}|${rule}`;
const sorted = (s: Iterable<string>) => [...s].sort();

interface Subject { name: string; root: () => string; language?: string; corpus?: CorpusName }

const SUBJECTS: Subject[] = [
  { name: 'OWASP BenchmarkJava 1.2 slice (33 cases, 11 categories)', corpus: 'owasp', root: () => materialize('owasp') },
  { name: 'Juliet Java 1.3 slice (6 cases)', corpus: 'juliet', root: () => materialize('juliet') },
  { name: 'TypeScript project (repo fixture)', root: () => TYPESCRIPT_SUBJECT },
  { name: 'Go service (synthetic handlers)', root: () => GO_SUBJECT },
  { name: 'OWASP BenchmarkPython 0.1 slice (42 cases, 14 categories)', corpus: 'owaspPython', root: () => materialize('owaspPython') },
];

/** The subject built from a corpus, by name, so a subject added anywhere in the list cannot shift it. */
function subjectOf(corpus: CorpusName): Subject {
  const s = SUBJECTS.find((x) => x.corpus === corpus);
  if (!s) throw new Error(`no subject for corpus ${corpus}`);
  return s;
}

let session: Session;
const roots = new Map<string, string>();

beforeAll(async () => {
  for (const s of SUBJECTS) roots.set(s.name, s.root());
  session = await connect([...roots.values()]);
}, 600_000);

afterAll(async () => {
  await session?.close();
});

for (const subject of SUBJECTS) {
  describe(subject.name, () => {
    let root: string;
    let cli: CliReport;
    let scan: Answer;

    beforeAll(async () => {
      root = roots.get(subject.name)!;
      cli = cliScan(root);
      scan = await call(session, 'scan', { path: root });
    }, 600_000);

    it('scan: the same finding set as the CLI', () => {
      const cliSet = new Set(cli.results.flatMap((r) => r.vulnerabilities.map((v) => key(r.file, v.line, v.type))));
      const mcpSet = new Set<string>([
        ...scan.findings.map((f: Answer) => key(f.file, f.line, f.rule_id)),
        ...scan.taintFlows.map((t: Answer) => key(t.file, t.sink_line, t.sink_type)),
      ]);
      expect(cliSet.size, 'the subject must produce findings, or the comparison proves nothing').toBeGreaterThan(0);
      expect(sorted(mcpSet)).toEqual(sorted(cliSet));
    });

    it('taint_paths: the CLI\'s cross-file taint paths, at the same sinks', async () => {
      const a = await call(session, 'taint_paths', { project_root: root, max_paths: 500 });
      const cliPaths = (cli as unknown as { cross_file_taint_paths?: Answer[] }).cross_file_taint_paths ?? [];
      expect(a.totalMatching).toBe(cliPaths.length);
      expect(a.totalMatching).toBe(scan.crossFileTaintPaths.length);
      const viaMcp = a.paths.map((p: Answer) => key(p.sink.file, p.sink.line, p.sink.type));
      const viaCli = cliPaths.slice(0, 500).map((p: Answer) => key(p.sink?.file, p.sink?.line, p.sink?.type));
      expect(sorted(viaMcp)).toEqual(sorted(viaCli));
    });

    it('list_reachable_sinks: every taint sink is listed, the CLI\'s and the server\'s', async () => {
      const a = await call(session, 'list_reachable_sinks', { project_root: root });
      const listed = new Set<string>(a.sinks.map((s: Answer) => key(s.file, s.sink_line, s.sink_type)));
      // A CLI finding with a source is a taint finding; its sink is (file, line, type).
      const cliTaint = cli.results.flatMap((r) => r.vulnerabilities.filter((v) => v.source).map((v) => key(r.file, v.line, v.type)));
      for (const k of cliTaint) expect(listed).toContain(k);
      for (const t of scan.taintFlows) expect(listed).toContain(key(t.file, t.sink_line, t.sink_type));
    });

    it('explain_finding: every finding explains to itself', async () => {
      // Taint flows carry no finding id; the findings do.
      const ids: string[] = scan.findings
        .map((f: Answer) => f.id ?? f.finding_id)
        .filter((id: unknown): id is string => typeof id === 'string');
      expect(ids.length).toBeGreaterThan(0);
      for (const id of ids) {
        const a = await call(session, 'explain_finding', { project_root: root, finding_id: id });
        expect(a.finding.id).toBe(id);
      }
    });

    it('find_similar: what it returns shares the rule', async () => {
      // Taint flows carry no finding id, so the anchor is a scan finding; every subject has one.
      const anchor = scan.findings[0] as Answer | undefined;
      expect(anchor, 'the subject must produce a scan finding to anchor find_similar').toBeDefined();
      const a = await call(session, 'find_similar', { project_root: root, finding_id: anchor!.id, match_by: 'rule' });
      expect(a.totalMatches).toBeGreaterThanOrEqual(a.similar.length);
      for (const m of a.similar) expect(m.rule_id).toBe(anchor!.rule_id);
    });

    it('attack_surface_summary agrees with list_entry_points', async () => {
      const list = await call(session, 'list_entry_points', { project_root: root });
      const summary = await call(session, 'attack_surface_summary', { project_root: root });
      expect(summary.totals.entryPoints).toBe(list.totalEntryPoints);
    });
  });
}

type Truth = Readonly<Record<string, { cwe: string; vulnerable: boolean }>>;

function scorecard(label: string, subject: Subject, truth: Truth, pinnedTp: number, pinnedFp: number): void {
  it(`${label}: flags the same cases, and the real and safe cases flagged are pinned`, async () => {
    const root = roots.get(subject.name)!;
    const cli = cliScan(root);
    const scan = await call(session, 'scan', { path: root });
    const flagged = (pairs: Array<[file: string, cwe: string | undefined]>) => {
      const out = new Set<string>();
      for (const [file, cwe] of pairs) {
        const t = truth[basename(file)];
        if (t && cwe === t.cwe) out.add(basename(file));
      }
      return out;
    };
    const viaCli = flagged(cli.results.flatMap((r) => r.vulnerabilities.map((v) => [r.file, v.cwe] as [string, string | undefined])));
    const viaMcp = flagged([
      ...scan.findings.map((f: Answer) => [f.file, f.cwe ?? f.cwe_id] as [string, string | undefined]),
      ...scan.taintFlows.map((t: Answer) => [t.file, t.cwe ?? t.cwe_id] as [string, string | undefined]),
    ]);
    expect(sorted(viaMcp)).toEqual(sorted(viaCli));
    const real = Object.entries(truth).filter(([, t]) => t.vulnerable).map(([f]) => f);
    const safe = Object.entries(truth).filter(([, t]) => !t.vulnerable).map(([f]) => f);
    const tp = real.filter((f) => viaMcp.has(f));
    const fp = safe.filter((f) => viaMcp.has(f));
    // The benchmark line for the PR and the session note.
    const missed = real.filter((f) => !viaMcp.has(f));
    console.log(
      `[conformance] ${label} on ${cli.version}: TP ${tp.length}/${real.length}, FP ${fp.length}/${safe.length}` +
        (missed.length ? `; missed ${missed.join(', ')}` : '') +
        (fp.length ? `; flagged safe ${fp.join(', ')}` : ''),
    );
    expect(tp.length).toBeGreaterThanOrEqual(pinnedTp);
    expect(fp.length).toBeLessThanOrEqual(pinnedFp);
  });
}

/**
 * Real cases of the slice flagged at the time of writing: 22 of 22 on the
 * workspace build. The hash cases 00003 and 00029 load their algorithm from
 * benchmark.properties, which the server forwards to the engine since #137
 * (cognium-mcp#134); a server released before that flags 20 and disagrees
 * with the CLI on those two. A drop is a regression to explain.
 */
const PINNED_OWASP_TP = 22;

/**
 * Safe cases of the slice flagged at the time of writing: 0 of 11. A rise is a
 * new false positive to explain.
 */
const PINNED_OWASP_FP = 0;

/**
 * The Python slice at the time of writing (cognium 5.3.1, circle-ir 4.30.2):
 * 10 of 28 real cases flagged, through both doors alike, and 0 of 14 safe ones.
 * The ten are the non-taint categories (hash, redirect, securecookie,
 * trustbound, weakrand). Every taint category is missed: BenchmarkPython
 * declares each route inside `def init(app):`, and the engine reports no flow
 * from a handler nested in a function (the same handler at module level gives
 * its CWE-78). When that is fixed this pin rises; a drop is a regression to
 * explain, and so is any safe case flagged.
 */
const PINNED_OWASP_PY_TP = 10;
const PINNED_OWASP_PY_FP = 0;

describe('OWASP scorecard rule: the same verdict per case through both doors', () => {
  scorecard('OWASP slice', subjectOf('owasp'), CORPORA.owasp.truth, PINNED_OWASP_TP, PINNED_OWASP_FP);
  scorecard('OWASP Python slice', subjectOf('owaspPython'), CORPORA.owaspPython.truth, PINNED_OWASP_PY_TP, PINNED_OWASP_PY_FP);
});

describe('Juliet method level: every bad() flagged, no good*() flagged, through both doors', () => {
  it('each case has a taint path whose sink is in bad(), and none in a good method', async () => {
    const root = roots.get(subjectOf('juliet').name)!;
    // The method a line falls in: the last `public|private void name(` at or above it.
    const methodAt = (file: string, line: number): string => {
      let name = '(class)';
      readFileSync(file, 'utf8').split('\n').forEach((text, i) => {
        const m = /^\s*(?:public|private)\s+void\s+(\w+)\s*\(/.exec(text);
        if (m && i + 1 <= line) name = m[1];
      });
      return name;
    };
    const verdicts = (sinks: Array<{ file: string; line: number }>) => {
      const out = new Set<string>();
      for (const s of sinks) out.add(`${basename(s.file)} ${methodAt(s.file, s.line).startsWith('good') ? 'good' : methodAt(s.file, s.line)}`);
      return sorted(out);
    };
    const cli = cliScan(root) as CliReport & { cross_file_taint_paths?: Answer[] };
    const viaCli = verdicts((cli.cross_file_taint_paths ?? []).map((p) => ({ file: p.sink.file, line: p.sink.line })));
    const a = await call(session, 'taint_paths', { project_root: root, max_paths: 500 });
    const viaMcp = verdicts(a.paths.map((p: Answer) => ({ file: p.sink.file, line: p.sink.line })));
    expect(viaMcp).toEqual(viaCli);
    const cases = CORPORA.juliet.files.filter((f) => f.startsWith('src/testcases/')).map((f) => basename(f));
    // One verdict per case, and it is bad(): no case missed, no good method flagged.
    expect(viaMcp).toEqual(sorted(cases.map((c) => `${c} bad`)));
  });
});

describe('Go handlers: both injections flagged, the parameterised query not, through both doors', () => {
  it('flags the command and SQL sinks, and no taint sink in safeHandler', async () => {
    const root = GO_SUBJECT;
    const lines = readFileSync(resolve(root, 'main.go'), 'utf8').split('\n');
    const lineOf = (needle: string) => {
      const i = lines.findIndex((l) => l.includes(needle));
      expect(i, `main.go has ${needle}`).toBeGreaterThanOrEqual(0);
      return i + 1;
    };
    const cmdLine = lineOf('exec.Command(');
    const sqlLine = lineOf('db.Query("SELECT name FROM users WHERE id = " + id)');
    const safeLine = lineOf('db.Query("SELECT name FROM users WHERE id = ?", id)');

    const cli = cliScan(root);
    const viaCli = new Set<string>(
      cli.results
        .filter((r) => basename(r.file) === 'main.go')
        .flatMap((r) => r.vulnerabilities.filter((v) => v.source).map((v) => `${v.line} ${v.type}`)),
    );
    const scan = await call(session, 'scan', { path: root });
    const viaMcp = new Set<string>(
      scan.taintFlows
        .filter((t: Answer) => basename(t.file) === 'main.go')
        .map((t: Answer) => `${t.sink_line} ${t.sink_type}`),
    );
    for (const [door, set] of [['CLI', viaCli], ['MCP', viaMcp]] as const) {
      expect(set, door).toContain(`${cmdLine} command_injection`);
      expect(set, door).toContain(`${sqlLine} sql_injection`);
      expect([...set].filter((k) => k.startsWith(`${safeLine} `)), `${door}: safeHandler`).toEqual([]);
    }
    expect(sorted(viaMcp)).toEqual(sorted(viaCli));
  });
});

describe('check_sanitizer: the catalog answers known cases', () => {
  it('ESAPI encodeForHTML is an XSS sanitizer; String.trim is not a SQL one', async () => {
    const yes = await call(session, 'check_sanitizer', {
      function_qualified_name: 'org.owasp.esapi.Encoder.encodeForHTML',
      sink_type: 'xss',
      language: 'java',
    });
    const no = await call(session, 'check_sanitizer', {
      function_qualified_name: 'java.lang.String.trim',
      sink_type: 'sql_injection',
      language: 'java',
    });
    expect(JSON.stringify(yes)).not.toEqual(JSON.stringify(no));
    expect(yes.isValidSanitizer).toBe(true);
    expect(no.isValidSanitizer).toBe(false);
  });
});
