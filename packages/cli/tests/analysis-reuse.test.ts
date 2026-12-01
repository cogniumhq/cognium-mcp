/**
 * `ctx.analysis` (5.1): a module's AI commands read the base's analysis
 * instead of parsing again. One analysis per root per run, shared by every
 * module command and by `scan --llm`; `stats()` shows it. No model is called
 * here: the module is a fake that only asks for the analysis.
 */
import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { buildProgram } from '../src/program.js';
import { makeAnalysis } from '../src/analysis.js';
import { installedCircleIr } from '../src/analysis.js';
import type { CommandContext, CommandModule } from '../src/module-contract.js';
import type { LoadCommandModulesResult } from '../src/loader.js';
import { FIX } from './helpers.js';

const mm = installedCircleIr().split('.').slice(0, 2).join('.');

describe('ctx.analysis', () => {
  it('analyses a root once and hands every later call the same result', async () => {
    const analysis = makeAnalysis();
    const root = join(FIX, 'vuln');
    const first = await analysis.project(root);
    const second = await analysis.project(root);
    expect(second).toBe(first);
    expect(first).toBeTypeOf('object');
    expect(analysis.stats?.()).toEqual({ computed: 1, reused: 1 });
  });

  it('keys on the language and test filter too', async () => {
    let runs = 0;
    const analysis = makeAnalysis(async () => ({ run: ++runs }));
    const root = join(FIX, 'vuln');
    await analysis.project(root);
    await analysis.project(root, { language: 'java' });
    await analysis.project(root, { excludeTests: true });
    await analysis.project(root, { language: 'java' });
    expect(runs).toBe(3);
    expect(analysis.stats?.()).toEqual({ computed: 3, reused: 1 });
  });

  it('module commands and scan --llm share one analysis in a run', async () => {
    let runs = 0;
    const analysis = makeAnalysis(async () => ({ run: ++runs }));
    const seen: unknown[] = [];
    const contexts: CommandContext[] = [];
    const root = join(FIX, 'vuln');
    const mod: CommandModule = {
      id: 'fake-ai', version: '9.9.9', licence: 'PolyForm-Noncommercial-1.0.0', circleIrRange: mm,
      commands: ['health'],
      register(program, ctx) {
        contexts.push(ctx);
        // `health` the way the real one is built: two stages over one project.
        program.command('health [path]').description('fake').action(async (p: string) => {
          seen.push(await ctx.analysis.project(p));
          seen.push(await ctx.analysis.project(p));
        });
      },
      scanLlm: {
        async run(p, _options, ctx) {
          contexts.push(ctx);
          seen.push(await ctx.analysis.project(p));
        },
      },
    };
    const loaded: LoadCommandModulesResult = { modules: [mod], refusals: [] };
    const program = buildProgram(loaded, {}, analysis);
    await program.parseAsync(['health', root], { from: 'user' });
    await program.parseAsync(['scan', root, '--llm'], { from: 'user' });
    expect(runs).toBe(1);
    expect(seen).toHaveLength(3);
    expect(new Set(seen).size).toBe(1);
    expect(contexts[0].analysis).toBe(contexts[1].analysis);
    expect(analysis.stats?.()).toEqual({ computed: 1, reused: 2 });
  });
});
