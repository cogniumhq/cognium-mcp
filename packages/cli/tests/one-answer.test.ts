/**
 * the CLI and the MCP tool give the same answer on the same
 * pin. `deps` calls the tool's handler, so it is equal by construction; `scan`
 * is compared on the finding set (file, line, rule), the part both shapes
 * carry. Since 5.1, `deadcode`, `reach` and `depcalls -f json` print the
 * tool's JSON text byte for byte, and `callers` / `callees` give
 * the `find_callers` / `find_callees` answer (all but the engine's `timing`).
 *
 * Known subjects: `deps` is compared on a tree whose snapshot matches (the
 * server's Maven fixture: Log4Shell and its two follow-ups, snakeyaml), alone
 * and against a baseline, with the advisory ids pinned; and for each taint
 * finding the CLI reports, `describe_sink` gives the CLI's CWE and title and
 * `describe_source` knows the source type the same MCP flow names.
 *
 * The MCP side goes over a real MCP transport (`callServerTool`: an in-memory
 * client and server, the tool's schema and the server's confinement); the CLI
 * side is the built binary in a child process.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { cpSync, mkdtempSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { callServerTool } from '../src/mcp-client.js';
import { cognium, FIX, PKG } from './helpers.js';

/** The server package's fixtures: one copy, read by both doors. */
const SERVER_FIX = join(PKG, '..', 'mcp-server', 'tests', 'fixtures');

async function mcpText(tool: string, args: Record<string, unknown>): Promise<string> {
  const r = await callServerTool(tool, args);
  expect(r.isError, r.text).toBe(false);
  return r.text;
}

const key = (file: string, line: number, rule: string) => `${file}|${line}|${rule}`;

describe('one answer', () => {
  for (const dir of ['vuln', 'clean']) {
    it(`scan ${dir}: the same findings as MCP scan`, async () => {
      const root = join(FIX, dir);
      const cli = JSON.parse(cognium(['scan', root, '-f', 'json', '-q']).stdout) as {
        results: Array<{ file: string; vulnerabilities: Array<{ type: string; line: number }> }>;
      };
      const cliSet = new Set(cli.results.flatMap((r) => r.vulnerabilities.map((v) => key(r.file, v.line, v.type))));
      const mcp = await callServerTool('scan', { path: root });
      const s = mcp.structured as {
        findings: Array<{ file: string; line: number; rule_id: string }>;
        taintFlows: Array<{ file: string; sink_line: number; sink_type: string }>;
      };
      const mcpSet = new Set([
        ...s.findings.map((f) => key(f.file, f.line, f.rule_id)),
        ...s.taintFlows.map((t) => key(t.file, t.sink_line, t.sink_type)),
      ]);
      expect([...cliSet].sort()).toEqual([...mcpSet].sort());
    });
  }

  it('deps: the analyze_dependencies answer, unchanged', async () => {
    const root = join(FIX, 'vuln');
    const cli = cognium(['deps', root, '-f', 'json']);
    const mcp = await callServerTool('analyze_dependencies', { project_root: root });
    if (mcp.isError) {
      // No snapshot in the fixture: both refuse the same way.
      expect(cli.code).toBe(2);
      expect(cli.stderr).toContain(mcp.text);
    } else {
      const strip = (o: Record<string, unknown>) => { const { analysisMs: _a, cacheHit: _c, ...rest } = o; return rest; };
      expect(strip(JSON.parse(cli.stdout))).toEqual(strip(mcp.structured!));
    }
  });

  describe('known subjects: dependency advisories and the catalogs behind a finding', () => {
    // The server package's Maven fixture carries a hand-written OSV snapshot
    // (`.cognium/advisory/osv-maven`: public advisory ids, other fields
    // abridged), so `deps` takes its match branch here, not the refusal above.
    const maven = join(SERVER_FIX, 'dependencies', 'maven-multi');
    const strip = (o: Record<string, unknown>) => { const { analysisMs: _a, cacheHit: _c, ...rest } = o; return rest; };
    type Match = { name: string; version: string; advisory: { id: string } };
    const ids = (ms: Match[]) => ms.map((m) => `${m.name}@${m.version} ${m.advisory.id}`);
    const LOG4J = ['GHSA-7rjr-3q55-vv33', 'GHSA-8489-44mv-ggj8', 'GHSA-jfh8-c2jp-5v3q'];
    let tmp: string;
    let head: string;
    beforeAll(() => {
      // The head pin: log4j bumped to 2.17.1 in the parent and re-resolved in app.
      tmp = realpathSync(mkdtempSync(join(tmpdir(), 'cognium-deps-')));
      head = join(tmp, 'head');
      cpSync(maven, head, { recursive: true });
      const pom = join(head, 'pom.xml');
      writeFileSync(pom, readFileSync(pom, 'utf8').replace('<log4j.version>2.14.1<', '<log4j.version>2.17.1<'));
      const tree = join(head, 'app', 'dependency-tree.txt');
      writeFileSync(tree, readFileSync(tree, 'utf8').replaceAll('2.14.1', '2.17.1'));
    });
    afterAll(() => rmSync(tmp, { recursive: true, force: true }));

    it('deps -f json on a tree with a snapshot: the analyze_dependencies matches, exit 1', async () => {
      const cli = cognium(['deps', maven, '-f', 'json']);
      expect(cli.code, cli.stderr).toBe(1);
      const mcp = await callServerTool('analyze_dependencies', { project_root: maven });
      expect(mcp.isError, mcp.text).toBe(false);
      const c = JSON.parse(cli.stdout) as Record<string, unknown> & { matches: Match[] };
      expect(strip(c)).toEqual(strip(mcp.structured!));
      // log4j-core 2.14.1 (Log4Shell and its two follow-ups) and snakeyaml 1.33.
      expect(ids(c.matches)).toEqual([
        ...LOG4J.map((id) => `org.apache.logging.log4j:log4j-core@2.14.1 ${id}`),
        'org.yaml:snakeyaml@1.33 GHSA-mjmj-j48q-9wg2',
      ]);
    });

    it('deps --baseline -f json: the delta analyze_dependencies gives with baseline_root', async () => {
      const cli = cognium(['deps', head, '--baseline', maven, '-f', 'json']);
      expect(cli.code, cli.stderr).toBe(1);
      const mcp = await callServerTool('analyze_dependencies', { project_root: head, baseline_root: maven });
      expect(mcp.isError, mcp.text).toBe(false);
      const c = JSON.parse(cli.stdout) as Record<string, unknown> & {
        delta: { advisories: { removed: Match[]; added: Match[]; persisting: Match[] } };
      };
      expect(strip(c)).toEqual(strip(mcp.structured!));
      const a = c.delta.advisories;
      expect(a.removed.map((m) => m.advisory.id)).toEqual(LOG4J);
      expect(a.added).toEqual([]);
      expect(a.persisting.map((m) => m.advisory.id)).toEqual(['GHSA-mjmj-j48q-9wg2']);
    });

    // The client e2e suite's fixtures, small and synthetic, each with a fictional
    // advisory snapshot where it has a lockfile or a resolved tree.
    it.each([
      ['typescript', 'e2e-fixture-widget@2.1.0 TEST-E2E-NPM-0001'],
      ['java', 'org.example.e2e:parsekit@1.2.0 TEST-E2E-MVN-0001'],
    ])('deps -f json on the e2e %s fixture: the analyze_dependencies matches', async (language, match) => {
      const root = join(SERVER_FIX, 'e2e', language);
      const cli = cognium(['deps', root, '-f', 'json']);
      expect(cli.code, cli.stderr).toBe(1);
      const mcp = await callServerTool('analyze_dependencies', { project_root: root });
      expect(mcp.isError, mcp.text).toBe(false);
      const c = JSON.parse(cli.stdout) as Record<string, unknown> & { matches: Match[] };
      expect(strip(c)).toEqual(strip(mcp.structured!));
      expect(ids(c.matches)).toEqual([match]);
    });

    type CliFinding = { type: string; line: number; cwe?: string; rule_title?: string; source?: { line: number } };
    type Flow = { file: string; sink_line: number; sink_type: string; source_line: number; source_type: string };
    /** `cognium scan -f json` and MCP `scan` on one tree: both finding sets, and the MCP taint flows. */
    async function scanBoth(root: string): Promise<{ cli: Array<CliFinding & { file: string }>; cliSet: string[]; mcpSet: string[]; flows: Flow[] }> {
      const run = cognium(['scan', root, '-f', 'json', '-q']);
      expect([0, 1], run.stderr).toContain(run.code);
      const report = JSON.parse(run.stdout) as { results: Array<{ file: string; vulnerabilities: CliFinding[] }> };
      const cli = report.results.flatMap((r) => r.vulnerabilities.map((v) => ({ ...v, file: r.file })));
      const mcp = await callServerTool('scan', { path: root });
      expect(mcp.isError, mcp.text).toBe(false);
      const s = mcp.structured as { findings: Array<{ file: string; line: number; rule_id: string }>; taintFlows: Flow[] };
      return {
        cli,
        cliSet: [...new Set(cli.map((v) => key(v.file, v.line, v.type)))].sort(),
        mcpSet: [...new Set([
          ...s.findings.map((f) => key(f.file, f.line, f.rule_id)),
          ...s.taintFlows.map((t) => key(t.file, t.sink_line, t.sink_type)),
        ])].sort(),
        flows: s.taintFlows,
      };
    }

    // [subject, root, language for the catalogs, the taint findings pinned (basename:line rule)]
    const subjects: Array<[string, () => string, string, string[]]> = [
      ['vuln (java)', () => join(FIX, 'vuln'), 'java', ['UserController.java:9 sql_injection']],
      ['e2e typescript', () => join(SERVER_FIX, 'e2e', 'typescript'), 'typescript', ['server.ts:9 sql_injection']],
      ['e2e java', () => join(SERVER_FIX, 'e2e', 'java'), 'java', ['AdminServlet.java:12 command_injection']],
      ['e2e python', () => join(SERVER_FIX, 'e2e', 'python'), 'python', []],
      ['e2e go', () => join(SERVER_FIX, 'e2e', 'go'), 'go', []],
    ];

    it.each(subjects)('scan %s: the same findings as MCP scan, the taint findings pinned', async (_name, root, _language, pinned) => {
      const { cli, cliSet, mcpSet } = await scanBoth(root());
      expect(cliSet).toEqual(mcpSet);
      const taint = cli.filter((v) => v.source).map((v) => `${basename(v.file)}:${v.line} ${v.type}`).sort();
      expect(taint).toEqual(pinned);
    });

    it.each(subjects.filter(([, , , pinned]) => pinned.length > 0))(
      'describe_sink and describe_source know each taint finding the CLI reports on %s',
      async (_name, root, language) => {
        const { cli, flows } = await scanBoth(root());
        const taint = cli.filter((v) => v.source);
        expect(taint.length).toBeGreaterThan(0);
        for (const v of taint) {
          // The sink's catalog entry carries the CWE and title the CLI printed.
          const sink = await callServerTool('describe_sink', { sink_type: v.type, language });
          expect(sink.isError, sink.text).toBe(false);
          expect(sink.structured).toMatchObject({ sink_type: v.type, cwe: v.cwe, name: v.rule_title });
          // The same flow through MCP names its source type; the source catalog has patterns for it.
          const flow = flows.find((f) => f.file === v.file && f.sink_line === v.line && f.sink_type === v.type);
          expect(flow, `${v.file}:${v.line} ${v.type}`).toBeDefined();
          expect(flow!.source_line).toBe(v.source!.line);
          const source = await callServerTool('describe_source', { source_type: flow!.source_type, language });
          expect(source.isError, source.text).toBe(false);
          expect((source.structured as { totalPatterns: number }).totalPatterns).toBeGreaterThan(0);
        }
      },
    );
  });

  describe('graph facts, byte for byte (5.1)', () => {
    const head = join(SERVER_FIX, 'graph-facts', 'head');
    const base = join(SERVER_FIX, 'graph-facts', 'base');
    const java = join(SERVER_FIX, 'graph-facts-java', 'head');

    it('deadcode -f json is find_dead_code with the CLI default verdicts', async () => {
      const cli = cognium(['deadcode', head, '-f', 'json']);
      expect(cli.code, cli.stderr).toBe(0);
      expect(cli.stdout).toBe((await mcpText('find_dead_code', { project_root: head, verdicts: ['dead', 'may-be-live'] })) + '\n');
    });

    it('deadcode --verdicts live,may-be-live,dead is find_dead_code with no arguments but the root', async () => {
      const cli = cognium(['deadcode', head, '-f', 'json', '--verdicts', 'live,may-be-live,dead']);
      expect(cli.code, cli.stderr).toBe(0);
      expect(cli.stdout).toBe((await mcpText('find_dead_code', { project_root: head })) + '\n');
    });

    it('deadcode maps --language, --root-kinds and --limit onto the tool inputs', async () => {
      const cli = cognium(['deadcode', java, '-f', 'json', '-l', 'java', '--root-kinds', 'main,export', '--verdicts', 'dead', '--limit', '1']);
      expect(cli.code, cli.stderr).toBe(0);
      const mcp = await mcpText('find_dead_code', { project_root: java, language: 'java', root_kinds: ['main', 'export'], verdicts: ['dead'], limit: 1 });
      expect(cli.stdout).toBe(mcp + '\n');
    });

    it('deadcode -f json -o writes the same bytes to the file', async () => {
      const dir = mkdtempSync(join(tmpdir(), 'cognium-dc-'));
      try {
        const out = join(dir, 'dc.json');
        const cli = cognium(['deadcode', head, '-f', 'json', '-o', out]);
        expect(cli.code, cli.stderr).toBe(0);
        const { readFileSync } = await import('node:fs');
        expect(readFileSync(out, 'utf8')).toBe((await mcpText('find_dead_code', { project_root: head, verdicts: ['dead', 'may-be-live'] })) + '\n');
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });

    it('reach --base <dir> -f json is removal_reach', async () => {
      const cli = cognium(['reach', head, '--base', base, '-f', 'json']);
      expect(cli.code, cli.stderr).toBe(0);
      expect(cli.stdout).toBe((await mcpText('removal_reach', { project_root: head, baseline_root: base })) + '\n');
    });

    it('a request the tool refuses exits 2 with the tool\'s words', async () => {
      const cli = cognium(['reach', head, '--base', head, '-f', 'json']);
      expect(cli.code).toBe(2);
      const mcp = await callServerTool('removal_reach', { project_root: head, baseline_root: head });
      expect(mcp.isError).toBe(true);
      expect(cli.stderr).toContain(mcp.text.replace(/^Error: /, ''));
    });

    it.each([
      ['typescript', () => head],
      ['java', () => java],
      ['python', () => join(SERVER_FIX, 'graph-facts-python', 'base')],
      ['go', () => join(SERVER_FIX, 'graph-facts-go', 'base')],
    ])('entries -f json gives the index list_entry_points serves (%s)', async (language, root) => {
      const cli = cognium(['entries', root(), '-f', 'json']);
      expect(cli.code, cli.stderr).toBe(0);
      const c = JSON.parse(cli.stdout) as Record<string, unknown> & { entries: Array<Record<string, unknown>> };
      const mcp = await callServerTool('list_entry_points', { project_root: root() });
      expect(mcp.isError, mcp.text).toBe(false);
      const m = mcp.structured as Record<string, unknown> & { index: Record<string, unknown> & { entries: Array<Record<string, unknown>> } };
      expect(m.projectRoot).toBe(c.root);
      expect(m.scheme).toBe('entry-index@0.1');
      expect(m.entryIndexDigest).toBe(c.entryIndexDigest);
      expect(m.index.language).toBe(language);
      for (const k of ['language', 'engine', 'unresolvedRegistrations', 'partial', 'partialFiles', 'summary']) {
        expect(m.index[k], k).toEqual(c[k]);
      }
      // The index's entries are the engine's, plus the C4 names: decl, route, mounts (on a route), guards.
      const engineOnly = m.index.entries.map((e) => {
        const { decl, route: _r, guards: _g, ...rest } = e;
        expect(decl).toBe(e.id);
        if (e.kind === 'route' && Array.isArray(rest.mounts) && rest.mounts.length === 0) delete rest.mounts;
        return rest;
      });
      expect(engineOnly).toEqual(c.entries);
    });

    it('--limit is refused outside -f json', () => {
      expect(cognium(['deadcode', head, '--limit', '5']).code).toBe(2);
      expect(cognium(['deadcode', head, '-f', 'json', '--limit', '0']).code).toBe(2);
    });
  });

  describe('depcalls, byte for byte (5.1), from a local jar', () => {
    let tmp: string;
    let subject: string;
    let jarPath: string;
    beforeAll(() => {
      // realpath: on macOS the temp dir is under /var, a symlink to /private/var,
      // and the server reports the resolved path.
      tmp = realpathSync(mkdtempSync(join(tmpdir(), 'cognium-depcalls-')));
      subject = join(tmp, 'subject');
      const files: Record<string, string> = {
        'src/main/java/app/Reader.java':
          'package app;\nimport org.yaml.snakeyaml.Yaml;\npublic class Reader {\n  public Object read(String s) { return new Yaml().load(s); }\n}\n',
        'src/test/java/app/ReaderTest.java':
          'package app;\nimport org.junit.jupiter.api.Test;\npublic class ReaderTest {\n  @Test void reads() { new Reader().read("a: 1"); }\n}\n',
      };
      for (const [p, text] of Object.entries(files)) {
        mkdirSync(dirname(join(subject, p)), { recursive: true });
        writeFileSync(join(subject, p), text);
      }
      jarPath = join(tmp, 'snakeyaml-2.2.jar');
      writeFileSync(jarPath, jar(['META-INF/MANIFEST.MF', 'org/yaml/snakeyaml/Yaml.class']));
    });
    afterAll(() => rmSync(tmp, { recursive: true, force: true }));

    it('depcalls --jar -f json is dependency_calls with jar_path', async () => {
      const cli = cognium(['depcalls', subject, '--artifact', 'org.yaml:snakeyaml:2.2', '--jar', jarPath, '-f', 'json']);
      expect(cli.code, cli.stderr).toBe(0);
      const mcp = await mcpText('dependency_calls', { project_root: subject, artifact: 'org.yaml:snakeyaml:2.2', jar_path: jarPath });
      expect(cli.stdout).toBe(mcp + '\n');
      expect(JSON.parse(cli.stdout)).toMatchObject({ packageSource: 'jar', jar: jarPath });
    });
  });

  describe('callers / callees (5.1): the find_callers / find_callees answer', () => {
    const root = join(SERVER_FIX, 'navigation', 'project');
    // `timing` is the engine's wall clock; `cacheHit` is per process (A3 leaves both out).
    const strip = (text: string): Record<string, unknown> => {
      const { timing: _t, cacheHit: _c, ...rest } = JSON.parse(text) as Record<string, unknown>;
      return rest;
    };
    for (const [cmd, tool, symbol] of [
      ['callers', 'find_callers', 'app.Config.url'],
      ['callees', 'find_callees', 'app.Caller.viaInterface'],
    ] as const) {
      it(`${cmd} --symbol -f json`, async () => {
        const cli = cognium([cmd, root, '--symbol', symbol, '-f', 'json']);
        expect(cli.code, cli.stderr).toBe(0);
        expect(strip(cli.stdout)).toEqual(strip(await mcpText(tool, { project_root: root, symbol })));
      });
      it(`${cmd} --tiers exact --limit 1 -f json`, async () => {
        const cli = cognium([cmd, root, '--symbol', symbol, '--tiers', 'exact', '--limit', '1', '-f', 'json']);
        expect(cli.code, cli.stderr).toBe(0);
        expect(strip(cli.stdout)).toEqual(strip(await mcpText(tool, { project_root: root, symbol, tiers: ['exact'], limit: 1 })));
      });
      it(`${cmd} text names the symbol and the tiers`, () => {
        const cli = cognium([cmd, root, '--symbol', symbol]);
        expect(cli.code, cli.stderr).toBe(0);
        expect(cli.stdout).toContain(symbol);
        expect(cli.stdout).toMatch(/answer\(s\)/);
      });
    }
    it('callers needs --symbol or --site, not both (exit 2)', () => {
      expect(cognium(['callers', root]).code).toBe(2);
      expect(cognium(['callers', root, '--symbol', 'a.B.c', '--site', 'app/Caller.java:3:url']).code).toBe(2);
      expect(cognium(['callers', root, '--site', 'no-line']).code).toBe(2);
    });
    it('callers --site is the tool\'s site query', async () => {
      const site = { file: 'app/Caller.java', line: 1, method_name: 'url' };
      const cli = cognium(['callers', root, '--site', `${site.file}:${site.line}:${site.method_name}`, '-f', 'json']);
      expect(cli.code, cli.stderr).toBe(0);
      expect(strip(cli.stdout)).toEqual(strip(await mcpText('find_callers', { project_root: root, site })));
    });
  });
});

/** A zip of empty stored entries: enough central directory to list names (as the server's tests build one). */
function jar(names: string[]): Uint8Array {
  const enc = new TextEncoder();
  const b: number[] = [];
  const u16 = (n: number) => b.push(n & 0xff, (n >>> 8) & 0xff);
  const u32 = (n: number) => { u16(n & 0xffff); u16((n >>> 16) & 0xffff); };
  const at: number[] = [];
  for (const n of names) {
    at.push(b.length);
    const e = enc.encode(n);
    u32(0x04034b50); u16(20); u16(0); u16(0); u16(0); u16(0); u32(0); u32(0); u32(0); u16(e.length); u16(0); b.push(...e);
  }
  const cd = b.length;
  names.forEach((n, i) => {
    const e = enc.encode(n);
    u32(0x02014b50); u16(20); u16(20); u16(0); u16(0); u16(0); u16(0); u32(0); u32(0); u32(0);
    u16(e.length); u16(0); u16(0); u16(0); u16(0); u32(0); u32(at[i]); b.push(...e);
  });
  const size = b.length - cd;
  u32(0x06054b50); u16(0); u16(0); u16(names.length); u16(names.length); u32(size); u32(cd); u16(0);
  return Uint8Array.from(b);
}
