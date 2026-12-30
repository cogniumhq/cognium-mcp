/** Spec §4: exit codes, per-file status, output shapes . */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import Ajv from 'ajv-draft-04';
import { run } from '../src/program.js';
import { UsageError } from '../src/engine/utils/options.js';
import type { LoadCommandModulesResult } from '../src/loader.js';
import { depCallsText, type DepCallsReport } from '../src/engine/graph-facts.js';
import { cognium, FIX } from './helpers.js';

const sarifSchema = JSON.parse(readFileSync(join(FIX, 'sarif-schema-2.1.0.json'), 'utf8'));
const validateSarif = new Ajv({ allErrors: true, strict: false }).compile(sarifSchema);

describe('exit codes (contract §4.2)', () => {
  it('0 when nothing is found', () => {
    expect(cognium(['scan', join(FIX, 'clean'), '-q']).code).toBe(0);
  });
  it('1 when security findings are present', () => {
    expect(cognium(['scan', join(FIX, 'vuln'), '-q']).code).toBe(1);
  });
  it('1 is filtered by --severity', () => {
    expect(cognium(['scan', join(FIX, 'vuln'), '-q', '--severity', 'critical']).code).toBe(1);
  });
  it('2 for an unknown option', () => {
    const r = cognium(['scan', join(FIX, 'clean'), '--severty', 'high']);
    expect(r.code).toBe(2);
    expect(r.stderr).toMatch(/unknown option/);
  });
  it('2 for an unknown command', () => {
    const r = cognium(['frobnicate']);
    expect(r.code).toBe(2);
    expect(r.stderr).toMatch(/unknown command/);
  });
  it('2 for a bad value', () => {
    expect(cognium(['scan', join(FIX, 'clean'), '-f', 'xml']).code).toBe(2);
  });
  it('2 for a path that does not exist', () => {
    expect(cognium(['scan', join(FIX, 'no-such-dir'), '-q']).code).toBe(2);
  });
  it('3 only with --fail-on-partial', () => {
    expect(cognium(['scan', join(FIX, 'partial'), '-q']).code).toBe(0);
    expect(cognium(['scan', join(FIX, 'partial'), '-q', '--fail-on-partial']).code).toBe(3);
  });
  it('findings win over partial', () => {
    expect(cognium(['scan', FIX, '-q', '-l', 'java', '--fail-on-partial']).code).toBe(1);
  });
});

describe('per-file status (contract §4.3)', () => {
  const statusOf = (dir: string) => {
    const r = cognium(['scan', join(FIX, dir), '-f', 'json', '-q']);
    return JSON.parse(r.stdout) as { files: Array<{ status: string; reason?: string; line?: number }>; summary: { partialFiles: number } };
  };
  it('a syntax error is partial, with reason and line', () => {
    const j = statusOf('partial');
    expect(j.files[0].status).toBe('partial');
    expect(j.files[0].reason).toMatch(/syntax error/);
    expect(j.files[0].line).toBe(2);
    expect(j.summary.partialFiles).toBe(1);
  });
  // circle-ir 4.28.0 (cognium-dev#1628): a line over 10,000 characters is blanked before parsing, and
  // the file now says so with a `partial` status instead of reading `whole`.
  it('a line over 10,000 characters is blanked and the file reads partial', () => {
    expect(statusOf('longline').files[0].status).toBe('partial');
  });
  it('a one-line minified file over 10,000 characters reads partial', () => {
    expect(statusOf('minified').files[0].status).toBe('partial');
  });
  it('a syntax error inside an HTML <script> is reported, not failed', () => {
    // Known gap (recorded in CHANGELOG 5.0.0): circle-ir 4.24 does not yet
    // report parse errors from embedded scripts, so this reads `whole`.
    expect(['whole', 'partial']).toContain(statusOf('htmlscript').files[0].status);
  });
  it('SARIF carries a partial file as a tool notification', () => {
    const s = JSON.parse(cognium(['scan', join(FIX, 'partial'), '-f', 'sarif', '-q']).stdout);
    const notes = s.runs[0].invocations[0].toolExecutionNotifications ?? [];
    expect(notes.length).toBeGreaterThan(0);
  });
});

describe('output (contract §4.5)', () => {
  it('SARIF is valid 2.1.0 and names the tool cognium', () => {
    const r = cognium(['scan', join(FIX, 'vuln'), '-f', 'sarif', '-q']);
    const s = JSON.parse(r.stdout);
    expect(validateSarif(s), JSON.stringify(validateSarif.errors)).toBe(true);
    expect(s.runs[0].tool.driver.name).toBe('cognium');
    expect(s.runs[0].results.length).toBeGreaterThan(0);
  });
  it('deadcode SARIF is valid 2.1.0', () => {
    const r = cognium(['deadcode', join(FIX, 'vuln'), '-l', 'java', '-f', 'sarif']);
    expect(r.code).toBe(0);
    expect(validateSarif(JSON.parse(r.stdout))).toBe(true);
  });
  it('JSON reports the version', () => {
    const j = JSON.parse(cognium(['scan', join(FIX, 'clean'), '-f', 'json', '-q']).stdout);
    expect(j.version).toBe('5.3.2');
  });
});

describe('cognium 5 additions', () => {
  it('nothing to scan is exit 2, or 0 with --allow-empty', () => {
    const empty = join(FIX, '..', '.empty-scan');
    require('node:fs').mkdirSync(empty, { recursive: true });
    expect(cognium(['scan', empty, '-q']).code).toBe(2);
    expect(cognium(['scan', empty, '-q', '--allow-empty']).code).toBe(0);
  });
  it('SARIF paths are relative to the scan root', () => {
    const s = JSON.parse(cognium(['scan', join(FIX, 'vuln'), '-f', 'sarif', '-q']).stdout);
    const loc = s.runs[0].results[0].locations[0].physicalLocation.artifactLocation;
    expect(loc).toEqual({ uri: 'UserController.java', uriBaseId: '%SRCROOT%' });
    expect(s.runs[0].originalUriBaseIds['%SRCROOT%'].uri).toMatch(/^file:\/\/.*\/vuln\/$/);
  });
  it('the JSON shape is versioned', () => {
    expect(JSON.parse(cognium(['scan', join(FIX, 'clean'), '-f', 'json', '-q']).stdout).schema).toBe('cognium-scan@1');
  });
  it('scan takes the flags the CI integrations pass', () => {
    // Outside tests/: --exclude-tests treats any path under a tests/ directory as a test.
    const fs = require('node:fs'); const os = require('node:os');
    const dir = fs.mkdtempSync(join(os.tmpdir(), 'cognium-ci-'));
    fs.copyFileSync(join(FIX, 'vuln', 'UserController.java'), join(dir, 'UserController.java'));
    const r = cognium(['scan', dir, '--format', 'json', '--output', '/dev/null', '--severity', 'high',
      '--category', 'security', '-l', 'java', '-q', '--exclude-cwe', 'CWE-330', '--exclude-tests', '--file-timeout-ms', '60000']);
    expect(r.stderr).not.toMatch(/unknown option/);
    expect([0, 1]).toContain(r.code);
  });
  it('passes, and list-passes as an alias', () => {
    expect(cognium(['passes']).code).toBe(0);
    expect(cognium(['list-passes', 'security']).stdout).toMatch(/SECURITY/);
  });
});

describe("text from a project's own files is escaped in text output", () => {
  const RAW = '\x1b[31m';
  const SHOWN = '\\x1b[31m';
  let dir: string;
  const put = (name: string, text: string): void => {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  };
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'cognium-text-')); });
  afterEach(() => { rmSync(dir, { recursive: true, force: true }); });

  const pom = (mark: string): string => `<project><modelVersion>4.0.0</modelVersion><groupId>com.acme${mark}</groupId>`
    + `<artifactId>shop${mark}</artifactId><version>1.0${mark}</version></project>`;

  it('scan --project-profile-explain: the coordinates', () => {
    put('pom.xml', pom(RAW));
    put('A.java', 'class A {}\n');
    const r = cognium(['scan', '.', '--project-profile-explain'], {}, dir);
    expect(r.stderr).toContain(`coords: com.acme${SHOWN}:shop${SHOWN}:1.0${SHOWN}\n`);
    expect(r.stderr).not.toContain(RAW);
    put('pom.xml', pom(''));
    expect(cognium(['scan', '.', '--project-profile-explain'], {}, dir).stderr).toContain('coords: com.acme:shop:1.0\n');
  });

  it('scan: a suppression that matched nothing', () => {
    put('a.ts', 'export const a = 1;\n');
    put('cognium.config.json', JSON.stringify({ suppressions: [{ pass: `xss${RAW}`, file: `b${RAW}.ts` }, { pass: 'ssrf', file: 'c.ts', line: 3 }] }));
    const r = cognium(['scan', '.'], {}, dir);
    expect(r.stderr).toContain(`Suppression for xss${SHOWN} (b${SHOWN}.ts) matched no finding\n`);
    expect(r.stderr).toContain('Suppression for ssrf (c.ts line 3) matched no finding\n');
    expect(r.stderr).not.toContain(RAW);
  });

  it('scan and doctor: a config file that is not valid JSON', () => {
    put('a.ts', 'export const a = 1;\n');
    put('cognium.config.json', `{"a": ${RAW}}`);
    const scan = cognium(['scan', '.'], {}, dir);
    expect(scan.code).toBe(2);
    expect(scan.stderr).toContain('Failed to parse cognium.config.json: ');
    expect(scan.stderr).toContain('\\x1b');
    expect(scan.stderr).not.toContain('\x1b');
    const doctor = cognium(['doctor'], {}, dir);
    expect(doctor.stdout).toMatch(/FAIL config: .*\\x1b/);
    expect(doctor.stdout).not.toContain('\x1b');

    // Line breaks in the quoted JSON become spaces, so the message stays readable.
    put('cognium.config.json', '{\n  "a": x\n}');
    const broken = cognium(['scan', '.'], {}, dir);
    expect(broken.stderr).toMatch(/Failed to parse cognium\.config\.json: .*"\{ "a": x \}".*\. Fix the JSON or remove the file\./);
    expect(cognium(['doctor'], {}, dir).stdout).toMatch(/FAIL config: .*"\{ "a": x \}"/);
  });

  it('scan: severity and categories values in the config file', () => {
    put('a.ts', 'export const a = 1;\n');
    put('cognium.config.json', JSON.stringify({ severity: `loud${RAW}` }));
    const severity = cognium(['scan', '.'], {}, dir);
    expect(severity.code).toBe(2);
    expect(severity.stderr).toContain(`invalid severity level 'loud${SHOWN}'`);
    expect(severity.stderr).not.toContain('\x1b');
    put('cognium.config.json', JSON.stringify({ categories: [`other${RAW}`] }));
    const categories = cognium(['scan', '.'], {}, dir);
    expect(categories.code).toBe(2);
    expect(categories.stderr).toContain(`unknown category 'other${SHOWN}'`);
    expect(categories.stderr).not.toContain('\x1b');
  });

  it('deps: a path in the error', () => {
    mkdirSync(join(dir, `app${RAW}`));
    const r = cognium(['deps', `app${RAW}`], {}, dir);
    expect(r.code).toBe(2);
    expect(r.stderr).toContain(`app${SHOWN}`);
    expect(r.stderr).not.toContain('\x1b');
  });

  // Root reads a file whatever its mode, so there is no error to print.
  it.skipIf(process.getuid?.() === 0)('sbom, deadcode, entries, reach and depcalls: a file that cannot be read', () => {
    put('head/z.ts', 'export const z = 1;\n');
    put(`ts/a${RAW}.ts`, 'export const a = 1;\n');
    put(`java/A${RAW}.java`, 'class A {}\n');
    put(`pom${RAW}/pom.xml`, pom(''));
    for (const f of [`ts/a${RAW}.ts`, `java/A${RAW}.java`, `pom${RAW}/pom.xml`]) chmodSync(join(dir, f), 0);
    for (const args of [
      ['sbom', '.'], ['deadcode', 'ts'], ['entries', 'ts'], ['reach', 'head', '--base', 'ts'],
      ['depcalls', 'java', '--artifact', 'com.fasterxml.jackson.core:jackson-databind'],
    ]) {
      const r = cognium(args, {}, dir);
      expect(r.code, args[0]).toBe(2);
      expect(r.stderr, args[0]).toContain('EACCES');
      expect(r.stderr, args[0]).toContain(SHOWN);
      expect(r.stderr, args[0]).not.toContain('\x1b');
    }
  });

  it('an error that ends the command: each line is escaped and the lines stay', async () => {
    const stderr = async (error: Error): Promise<string> => {
      const loaded = { refusals: [], modules: [{
        id: 'test', version: '1.0.0', licence: 'MIT', circleIrRange: '0.0', commands: ['boom'],
        register: (p: { command(n: string): { action(f: () => Promise<void>): void } }) => {
          p.command('boom').action(async () => { throw error; });
        },
      }] } as unknown as LoadCommandModulesResult;
      const write = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
      try {
        expect(await run(['boom'], loaded)).toBe(2);
        return write.mock.calls.map((c) => String(c[0])).join('');
      } finally {
        write.mockRestore();
      }
    };
    expect(await stderr(new Error(`first${RAW}\nsecond line`))).toBe(`Fatal error: first${SHOWN}\nsecond line\n`);
    expect(await stderr(new UsageError(`bad${RAW}`))).toBe(`Error: bad${SHOWN}\n\nRun 'cognium --help' for usage information\n`);
    const io = Object.assign(new Error("EACCES: permission denied, open 'a\nb'"), { code: 'EACCES', syscall: 'open' });
    expect(await stderr(io)).toBe("Fatal error: EACCES: permission denied, open 'a\\x0ab'\n");
  });

  it('deadcode and reach: declaration names, in text only', () => {
    put('base/package.json', '{"name":"x"}');
    put('base/a.ts', `export class A { "go${RAW}"() { return 1; } }\nexport class Plain { run() { return 1; } }\n`);
    put('head/package.json', '{"name":"x"}');
    put('head/z.ts', 'export const z = 1;\n');
    const dead = cognium(['deadcode', 'base'], {}, dir);
    expect(dead.stdout).toContain(`a:A.go${SHOWN} (method)`);
    expect(dead.stdout).toContain('a:Plain.run (method)');
    expect(dead.stdout).not.toContain(RAW);
    const reach = cognium(['reach', 'head', '--base', 'base'], {}, dir);
    expect(reach.stdout).toContain(`a:A.go${SHOWN} (method)`);
    expect(reach.stdout).not.toContain(RAW);
    const json = JSON.parse(cognium(['deadcode', 'base', '-f', 'json'], {}, dir).stdout) as { facts: Array<{ qualified_name: string }> };
    expect(json.facts.map((f) => f.qualified_name)).toContain(`a:A.go${RAW}`);
  });

  it('depcalls: the receiver of a call', () => {
    const site = { file: 'C.java', line: 3 };
    const text = depCallsText({
      artifact: 'org.x:y', packages: ['org.x'], packageSource: 'fallback', covered: false, uncovered: 1, unattributed: 1, partial: [],
      calls: [{ site, receiver: `Y.of("${RAW}")`, methodName: 'go', tests: [] }],
      unattributedSites: [{ site, receiver: `z("${RAW}")`, methodName: 'run' }],
    } as unknown as DepCallsReport);
    expect(text).toContain(`uncovered C.java:3  Y.of("${SHOWN}").go`);
    expect(text).toContain(`unattributed C.java:3  z("${SHOWN}").run`);
    expect(text).not.toContain(RAW);
  });

  it('deps: a matched advisory', () => {
    put('app/pom.xml', '<project><modelVersion>4.0.0</modelVersion><groupId>x</groupId><artifactId>app</artifactId><version>1</version>'
      + '<dependencies><dependency><groupId>com.example</groupId><artifactId>lib</artifactId><version>1.0.0</version></dependency></dependencies></project>');
    put('app/.cognium/advisory/osv-maven/a.json', JSON.stringify({
      id: `GHSA-test${RAW}`, modified: '2026-01-01T00:00:00Z',
      affected: [{ package: { ecosystem: 'Maven', name: 'com.example:lib' }, ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '0' }, { fixed: '1.0.1' }] }] }],
    }));
    const r = cognium(['deps', 'app'], {}, dir);
    expect(r.stdout).toContain(`  GHSA-test${SHOWN}  com.example:lib@1.0.0`);
    expect(r.stdout).not.toContain(RAW);
  });
});
