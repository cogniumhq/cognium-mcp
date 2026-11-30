/** the three-state matrix, on the CLI. */
import { describe, it, expect } from 'vitest';
import { loadCommandModules, refusalLine } from '../src/loader.js';
import { buildProgram } from '../src/program.js';
import { AI_COMMANDS, type CommandModule } from '../src/module-contract.js';
import { installedCircleIr } from '../src/analysis.js';
import { cognium } from './helpers.js';

const BASE = ['scan', 'metrics', 'sbom', 'deadcode', 'reach', 'entries', 'depcalls', 'recheck', 'passes', 'init', 'version', 'doctor', 'license', 'mcp', 'deps', 'callers', 'callees'];
const mm = installedCircleIr().split('.').slice(0, 2).join('.');

function fakeModule(range: string, seen: string[] = []): CommandModule {
  return {
    id: 'fake-ai', version: '9.9.9', licence: 'PolyForm-Noncommercial-1.0.0', circleIrRange: range,
    commands: ['secrets', 'quality'],
    register(program) {
      program.command('secrets [path]').description('fake').action(() => { seen.push('secrets'); });
      program.command('quality [path]').description('fake').action(() => { seen.push('quality'); });
    },
  };
}

describe('state 0: circle-ir only', () => {
  it('lists every base command and a stub for every AI command', () => {
    const r = cognium(['--help']);
    for (const c of BASE) expect(r.stdout).toMatch(new RegExp(`\\n  ${c}\\b`));
    for (const c of AI_COMMANDS) expect(r.stdout).toMatch(new RegExp(`\\n  ${c}\\b`));
  });
  it('an AI command prints one refusal line and exits 2', () => {
    const r = cognium(['quality', '.']);
    expect(r.code).toBe(2);
    expect(r.stderr.trim().split('\n')).toHaveLength(1);
    expect(r.stderr).toMatch(/circle-ir-ai/);
  });
  it('scan --llm refuses the same way', () => {
    const r = cognium(['scan', '.', '--llm']);
    expect(r.code).toBe(2);
    expect(r.stderr).toMatch(/scan --llm/);
  });
  it('version says floor and no modules', () => {
    const r = cognium(['version', '--json']);
    const j = JSON.parse(r.stdout);
    expect(j.enablement.state).toBe('floor');
    expect(j.modules).toEqual([]);
  });
  it('a missing module is not a refusal', async () => {
    const loaded = await loadCommandModules({ specifiers: ['circle-ir-ai-not-installed/cli'] });
    expect(loaded.modules).toEqual([]);
    expect(loaded.refusals).toEqual([]);
  });
});

describe('state 1: the module installed', () => {
  it('loads a module on the same circle-ir minor and serves its commands', async () => {
    const seen: string[] = [];
    const loaded = await loadCommandModules({ specifiers: ['fake'], importer: async () => ({ default: fakeModule(mm, seen) }) });
    expect(loaded.modules).toHaveLength(1);
    const program = buildProgram(loaded, {});
    await program.parseAsync(['secrets', '.'], { from: 'user' });
    expect(seen).toEqual(['secrets']);
    const names = program.commands.map((c) => c.name());
    // its commands are its own; the other AI names keep their stubs
    expect(names.filter((n) => n === 'secrets')).toHaveLength(1);
    expect(names).toContain('health');
  });
  it('refuses a module on another circle-ir minor, with one line', async () => {
    const loaded = await loadCommandModules({ specifiers: ['fake'], importer: async () => ({ default: fakeModule('3.0') }) });
    expect(loaded.modules).toEqual([]);
    expect(loaded.refusals).toHaveLength(1);
    expect(loaded.refusals[0].reason).toMatch(/built against circle-ir 3\.0/);
    expect(refusalLine('secrets', loaded.refusals)).toMatch(/refused: fake-ai@9\.9\.9/);
  });
  it('refuses something that is not a command module', async () => {
    const loaded = await loadCommandModules({ specifiers: ['fake'], importer: async () => ({ default: { id: 'x' } }) });
    expect(loaded.refusals[0].reason).toBe('does not export a command module');
  });
  it('model-backed: scan --llm reaches the module only when it serves scanLlm', async () => {
    const calls: string[] = [];
    const mod: CommandModule = { ...fakeModule(mm), scanLlm: { async run(path) { calls.push(path); } } };
    const loaded = await loadCommandModules({ specifiers: ['fake'], importer: async () => mod });
    const program = buildProgram(loaded, {});
    await program.parseAsync(['scan', 'some/dir', '--llm'], { from: 'user' });
    expect(calls).toEqual(['some/dir']);
  });
});
