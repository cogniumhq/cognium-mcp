/** How much of a project an answer covers, so a file that was not analysed never reads as a clean one. */

import type { ProjectAnalysis } from 'circle-ir';
import { truncateArray, truncateString } from './serialize.js';

/** Files named in `notAnalysed` before the list is cut; `filesFound - filesAnalysed` still counts all. */
const MAX_NAMED = 50;

export interface Coverage {
  /** False when a file found was not analysed or a limit cut the analysis short. */
  complete: boolean;
  filesFound: number;
  filesAnalysed: number;
  reasons: string[];
  notAnalysed: Array<{ file: string; reason: string }>;
}

export function coverageOf(analysis: ProjectAnalysis, filesFound: number): Coverage {
  const notAnalysed = [
    ...(analysis.timed_out_files ?? []).map(f => ({ file: f.file, reason: `timed out after ${f.elapsed_ms}ms` })),
    ...(analysis.failed_files ?? []).map(f => ({ file: f.file, reason: truncateString(f.message, 512) ?? 'analysis failed' })),
  ];
  const filesAnalysed = analysis.files.length;
  const missing = Math.max(0, filesFound - filesAnalysed);
  const reasons: string[] = [];
  if (analysis.project_size_budget_exceeded === true) reasons.push('project size limit reached: the remaining files were not analysed');
  if (missing > 0) reasons.push(`${missing} of ${filesFound} file(s) not analysed`);
  if (analysis.cross_file_budget_exceeded === true) reasons.push('cross-file time limit reached: some flows between files may be missing');
  return {
    complete: reasons.length === 0,
    filesFound,
    filesAnalysed,
    reasons,
    notAnalysed: truncateArray(notAnalysed, MAX_NAMED).items,
  };
}
