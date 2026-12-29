/** A cross-file budget that cuts the scan short is visible, and there is none by default (cogniumhq/cognium-dev#1993). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cognium } from './helpers.js';

const CUT = /Cross-file budget exceeded/;

describe('--cross-file-budget-ms', () => {
  let dir: string;
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'cognium-budget-'));
    // Enough files that the cross-file phase cannot end within 1 ms.
    for (let i = 0; i < 400; i++) {
      writeFileSync(join(dir, `M${i}.java`), `public class M${i} {\n  int run${i}(int p) { return new M${(i + 1) % 400}().run${(i + 1) % 400}(p + 1); }\n}\n`);
    }
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const scan = (...flags: string[]) => cognium(['scan', dir, '-q', '--category', 'security', ...flags]);

  it('a scan that was cut exits 3 with --fail-on-partial, and 0 without', () => {
    const cut = scan('-f', 'json', '--cross-file-budget-ms', '1', '--fail-on-partial');
    expect(JSON.parse(cut.stdout).cross_file_budget_exceeded).toBe(true);
    expect(cut.stderr).toMatch(CUT);
    expect(cut.code).toBe(3);
    const lenient = scan('--cross-file-budget-ms', '1');
    expect(lenient.stdout).toMatch(CUT);
    expect(lenient.stderr).not.toMatch(CUT);
    expect(lenient.code).toBe(0);
  });

  it('says so on stderr for a SARIF report and for one written to a file', () => {
    expect(scan('-f', 'sarif', '--cross-file-budget-ms', '1').stderr).toMatch(CUT);
    expect(scan('--cross-file-budget-ms', '1', '-o', join(dir, 'report.txt')).stderr).toMatch(CUT);
  });

  it('findings still exit 1, and the size ceiling exits 3 with its reason', () => {
    const small = mkdtempSync(join(tmpdir(), 'cognium-ceiling-'));
    try {
      const flags = ['-q', '--category', 'security', '-f', 'json', '--fail-on-partial'];
      for (const n of ['a', 'b', 'c']) writeFileSync(join(small, `${n}.js`), `module.exports = function ${n}(x) { return x + 1; };\n`);
      const ceiling = cognium(['scan', small, ...flags, '--max-project-source-chars', '60']);
      expect(ceiling.stderr).toMatch(/Project size ceiling reached/);
      expect(ceiling.code).toBe(3);
      writeFileSync(join(small, 'd.js'), "const cp = require('child_process');\nmodule.exports = (req, res) => { cp.exec('ls ' + req.query.dir); };\n");
      const found = cognium(['scan', small, ...flags, '--cross-file-budget-ms', '1']);
      expect(JSON.parse(found.stdout).cross_file_budget_exceeded).toBe(true);
      expect(found.code).toBe(1);
    } finally {
      rmSync(small, { recursive: true, force: true });
    }
  });

  it('there is no limit by default', () => {
    const r = scan('-f', 'json', '--fail-on-partial');
    expect(JSON.parse(r.stdout).cross_file_budget_exceeded).toBe(false);
    expect(r.stderr).not.toMatch(CUT);
    expect(r.code).toBe(0);
    expect(cognium(['scan', '--help']).stdout.replace(/\s+/g, ' ')).toContain('cross-file phase [default: 0 = unlimited]');
  });
});
