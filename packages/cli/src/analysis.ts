/**
 * `ctx.analysis` for command modules: the base's circle-ir
 * analysis of a project, computed once per root per process.
 */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { createRequire } from 'node:module';
import { analyzeProject, type SupportedLanguage } from 'circle-ir';
import { collectFiles, detectLanguage, initWasm } from './engine/engine.js';
import type { CommandAnalysis } from './module-contract.js';

const require_ = createRequire(import.meta.url);

/** The circle-ir installed next to this CLI. */
export function installedCircleIr(): string {
  try {
    return (require_('circle-ir/package.json') as { version: string }).version;
  } catch {
    return 'unknown';
  }
}

/** What turns a project's files into circle-ir's `ProjectAnalysis`: `analyzeProject`, or a test's counter. */
export type ProjectAnalyzer = (
  inputs: Array<{ code: string; filePath: string; language: SupportedLanguage }>,
) => Promise<unknown>;

/**
 * `ctx.analysis`: one analysis per root (and language / test filter) per
 * process. Every command in the run, a module's AI commands included, that
 * calls `project(root)` gets the same promise; `stats()` says how many
 * analyses ran and how many calls reused one, so a module (and the tests)
 * can show it did not parse again.
 */
export function makeAnalysis(analyze: ProjectAnalyzer = (inputs) => analyzeProject(inputs, { crossFileBudgetMs: 0 })): CommandAnalysis {
  const memo = new Map<string, Promise<unknown>>();
  let computed = 0;
  let reused = 0;
  return {
    circleIrVersion: installedCircleIr(),
    stats: () => ({ computed, reused }),
    project(root, opts = {}) {
      const abs = resolve(root);
      const key = `${abs}\0${opts.language ?? ''}\0${opts.excludeTests ? 1 : 0}`;
      let p = memo.get(key);
      if (p) {
        reused++;
        return p;
      }
      computed++;
      p = (async () => {
        await initWasm(null);
        const files = await collectFiles(abs, {
          ...(opts.language ? { language: opts.language } : {}),
          ...(opts.excludeTests ? { excludeTests: true } : {}),
        });
        const inputs: Array<{ code: string; filePath: string; language: SupportedLanguage }> = [];
        for (const filePath of files) {
          const language = detectLanguage(filePath);
          if (!language) continue;
          inputs.push({ code: await readFile(filePath, 'utf8'), filePath, language: language as SupportedLanguage });
        }
        return analyze(inputs);
      })();
      memo.set(key, p);
      return p;
    },
  };
}
