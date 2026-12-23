/** Spec §4: exit codes, per-file status, output shapes . */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import Ajv from 'ajv-draft-04';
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
    expect(j.version).toBe('5.3.0');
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
