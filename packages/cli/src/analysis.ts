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

export function makeAnalysis(): CommandAnalysis {
  const memo = new Map<string, Promise<unknown>>();
  return {
    circleIrVersion: installedCircleIr(),
    project(root, opts = {}) {
      const abs = resolve(root);
      const key = `${abs}\0${opts.language ?? ''}\0${opts.excludeTests ? 1 : 0}`;
      let p = memo.get(key);
      if (!p) {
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
          return analyzeProject(inputs);
        })();
        memo.set(key, p);
      }
      return p;
    },
  };
}
