/** A scan that read only part of a project must not look like a whole one. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { formatJSON } from '../src/engine/formatters.js';
import { cognium } from './helpers.js';

describe('scan coverage', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'cognium-coverage-'));
    for (const n of ['a', 'b', 'c']) writeFileSync(join(dir, `${n}.js`), `module.exports = function ${n}(x) { return x + 1; };\n`);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const scan = (...flags: string[]) => cognium(['scan', dir, '--category', 'security', ...flags]);

  it('a scan stopped at the size ceiling warns on the status line and says so in JSON', () => {
    const r = scan('-f', 'json', '--max-project-source-chars', '60');
    expect(r.stderr).toMatch(/⚠.*Partial scan: 1 of 3 file\(s\) scanned/);
    expect(r.stderr).not.toContain('✔');
    const { coverage } = JSON.parse(r.stdout);
    expect(coverage).toMatchObject({ complete: false, files_found: 3, files_read: 1, files_analysed: 1 });
    expect(coverage.reasons).toEqual([{ reason: 'project-size-ceiling', message: expect.stringContaining('--max-project-source-chars'), files: 2 }]);
  });

  it('a whole scan keeps its tick and is complete', () => {
    const r = scan('-f', 'json');
    expect(r.stderr).toMatch(/✔.*Scanned 3 file\(s\)/);
    expect(JSON.parse(r.stdout).coverage).toEqual({ complete: true, files_found: 3, files_read: 3, files_analysed: 3, reasons: [] });
  });

  it('one file on its own is counted too', () => {
    const r = cognium(['scan', join(dir, 'a.js'), '-f', 'json', '-q']);
    expect(JSON.parse(r.stdout).coverage).toEqual({ complete: true, files_found: 1, files_read: 1, files_analysed: 1, reasons: [] });
  });

  it('names a cross-file limit and files that failed or timed out', () => {
    const report = JSON.parse(formatJSON(
      [
        { file: 'a.js', vulnerabilities: [] },
        { file: 'b.js', vulnerabilities: [], error: 'timed out', errorKind: 'timeout' },
        { file: 'c.js', vulnerabilities: [], error: 'boom' },
      ],
      { taintPaths: [], crossFileCalls: [], budgetExceeded: true, filesTotal: 3, filesRead: 3, filesAnalysed: 1 },
    ));
    expect(report.coverage).toMatchObject({ complete: false, files_found: 3, files_read: 3, files_analysed: 1 });
    expect(report.coverage.reasons.map((x: { reason: string; files?: number }) => [x.reason, x.files])).toEqual([
      ['cross-file-budget', undefined], ['file-timeout', 1], ['analysis-error', 1],
    ]);
  });
});
