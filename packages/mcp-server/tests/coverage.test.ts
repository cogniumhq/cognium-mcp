import { afterEach, describe, expect, it } from 'vitest';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { ProjectAnalysis } from 'circle-ir';
import { ProjectCache } from '../src/cache.js';
import { makeScanHandler } from '../src/tools/scan.js';
import { coverageOf, type Coverage } from '../src/util/coverage.js';
import { indexMtimes } from '../src/util/files.js';

const analysis = (extra: Partial<ProjectAnalysis>) =>
  ({ files: [{ file: 'a.js' }, { file: 'b.js' }], ...extra }) as unknown as ProjectAnalysis;

describe('coverageOf', () => {
  it('is complete when every file found was analysed', () => {
    expect(coverageOf(analysis({}), ['a.js', 'b.js'])).toEqual({ complete: true, filesFound: 2, filesAnalysed: 2, reasons: [], notAnalysed: [] });
  });

  it('names files that failed, timed out or could not be read', () => {
    const c = coverageOf(analysis({
      failed_files: [{ file: 'x.js', message: 'boom' }],
      timed_out_files: [{ file: 'y.js', elapsed_ms: 9, phase: 'taint' }],
    }), ['a.js', 'b.js', 'x.js', 'y.js', 'z.js']);
    expect(c).toMatchObject({ complete: false, filesFound: 5, filesAnalysed: 2, reasons: ['3 of 5 file(s) not analysed'] });
    expect(c.notAnalysed).toEqual([
      { file: 'y.js', reason: 'timed out after 9ms' }, { file: 'x.js', reason: 'boom' }, { file: 'z.js', reason: 'could not be read' },
    ]);
  });

  it('is not complete when a limit cut the analysis or the walk left something out', () => {
    expect(coverageOf(analysis({ cross_file_budget_exceeded: true }), ['a.js', 'b.js']).complete).toBe(false);
    expect(coverageOf(analysis({ project_size_budget_exceeded: true }), ['a.js', 'b.js', 'c.js']).reasons).toHaveLength(2);
    expect(coverageOf(analysis({}), ['a.js', 'b.js'], ['left out'])).toMatchObject({ complete: false, reasons: ['left out'] });
  });
});

describe('coverage of a scan', () => {
  let dir = '';
  afterEach(() => {
    if (!dir) return;
    try { chmodSync(join(dir, 'sub'), 0o755); } catch { /* no such folder in this test */ }
    rmSync(dir, { recursive: true, force: true });
  });
  const project = () => {
    dir = mkdtempSync(join(tmpdir(), 'mcp-coverage-'));
    writeFileSync(join(dir, 'a.js'), 'module.exports = function a(x) { return x + 1; };\n');
    writeFileSync(join(dir, 'x.kt'), 'fun x() {}\n');
    return dir;
  };
  const scan = async (args: { path: string; language?: 'python' }): Promise<Coverage> => {
    const handler = makeScanHandler({ cache: new ProjectCache() } as unknown as Parameters<typeof makeScanHandler>[0]);
    const r = await handler(args);
    return (JSON.parse((r.content[0] as { text: string }).text) as { coverage: Coverage }).coverage;
  };

  it('one file: complete when analysed, not when it has no analyser or another language is asked for', async () => {
    project();
    expect((await scan({ path: join(dir, 'a.js') })).complete).toBe(true);
    for (const c of [await scan({ path: join(dir, 'x.kt') }), await scan({ path: join(dir, 'a.js'), language: 'python' })]) {
      expect(c.complete).toBe(false);
      expect(c.reasons).toContain('the file asked for was not analysed');
    }
  });

  // Root reads every folder, so the case cannot be made there.
  it.skipIf(process.getuid?.() === 0)('a folder that cannot be read is a reason', async () => {
    mkdirSync(join(project(), 'sub'));
    writeFileSync(join(dir, 'sub', 's.js'), 'module.exports = 1;\n');
    chmodSync(join(dir, 'sub'), 0);
    const c = await scan({ path: dir });
    expect(c.complete).toBe(false);
    expect(c.reasons[0]).toMatch(/^folder could not be read: .*sub$/);
  });

  it('the file limit of the walk is a reason, and only when it left a file out', () => {
    project();
    writeFileSync(join(dir, 'b.js'), 'module.exports = 2;\n');
    const cut: string[] = [];
    expect(indexMtimes(dir, { maxFiles: 1, missed: cut }).size).toBe(1);
    expect(cut).toEqual([expect.stringContaining('only the first 1 files')]);
    const whole: string[] = [];
    expect(indexMtimes(dir, { maxFiles: 2, missed: whole }).size).toBe(2);
    expect(whole).toEqual([]);
  });
});
