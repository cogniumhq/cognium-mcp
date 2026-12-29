import { describe, expect, it } from 'vitest';
import type { ProjectAnalysis } from 'circle-ir';
import { coverageOf } from '../src/util/coverage.js';

const analysis = (extra: Partial<ProjectAnalysis>, files = 2) =>
  ({ files: Array.from({ length: files }, (_, i) => ({ file: `f${i}.js` })), ...extra }) as unknown as ProjectAnalysis;

describe('coverageOf', () => {
  it('is complete when every file found was analysed', () => {
    expect(coverageOf(analysis({}), 2)).toEqual({ complete: true, filesFound: 2, filesAnalysed: 2, reasons: [], notAnalysed: [] });
  });

  it('names files that failed or timed out', () => {
    const c = coverageOf(analysis({
      failed_files: [{ file: 'x.js', message: 'boom' }],
      timed_out_files: [{ file: 'y.js', elapsed_ms: 9, phase: 'taint' }],
    }), 4);
    expect(c).toMatchObject({ complete: false, filesFound: 4, filesAnalysed: 2, reasons: ['2 of 4 file(s) not analysed'] });
    expect(c.notAnalysed).toEqual([{ file: 'y.js', reason: 'timed out after 9ms' }, { file: 'x.js', reason: 'boom' }]);
  });

  it('is not complete when a limit cut the analysis', () => {
    expect(coverageOf(analysis({ cross_file_budget_exceeded: true }), 2).complete).toBe(false);
    expect(coverageOf(analysis({ project_size_budget_exceeded: true }), 5).reasons).toHaveLength(2);
  });
});
