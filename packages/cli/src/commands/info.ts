/** `version` and `doctor` (contract §4.6). */
import type { Command } from 'commander';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { installStatus, statusLines } from '../status.js';
import type { LoadCommandModulesResult } from '../loader.js';
import { initWasm } from '../engine/engine.js';
import { termSafeLine } from '../engine/utils/term-safe.js';
import { EXIT } from '../exit-codes.js';

export function registerInfoCommands(program: Command, loaded: LoadCommandModulesResult): void {
  program
    .command('version')
    .description('print the cognium, circle-ir, server and module versions and the licence state')
    .option('--json', 'as JSON')
    .action((opts: { json?: boolean }) => {
      const s = installStatus(loaded);
      if (opts.json) process.stdout.write(JSON.stringify(s, null, 2) + '\n');
      else process.stdout.write(statusLines(s).join('\n') + '\n');
    });

  program
    .command('doctor')
    .description('check this install: Node, the parsers, the config file, modules and licence (opens no connection)')
    .option('--json', 'as JSON')
    .action(async (opts: { json?: boolean }) => {
      const s = installStatus(loaded);
      const checks: Array<{ check: string; ok: boolean; detail: string }> = [];
      const [maj, min] = process.versions.node.split('.').map(Number);
      const nodeOk = maj > 20 || (maj === 20 && min >= 19);
      checks.push({ check: 'node', ok: nodeOk, detail: `${process.versions.node} (needs >= 20.19.0)` });
      try {
        await initWasm(null);
        checks.push({ check: 'parsers', ok: true, detail: 'tree-sitter grammars load' });
      } catch (err) {
        checks.push({ check: 'parsers', ok: false, detail: (err as Error).message });
      }
      const cfg = join(process.cwd(), 'cognium.config.json');
      if (existsSync(cfg)) {
        try {
          JSON.parse(readFileSync(cfg, 'utf8'));
          checks.push({ check: 'config', ok: true, detail: `${cfg} parses` });
        } catch (err) {
          checks.push({ check: 'config', ok: false, detail: `${cfg}: ${(err as Error).message}` });
        }
      } else {
        checks.push({ check: 'config', ok: true, detail: 'no cognium.config.json here (defaults apply)' });
      }
      for (const r of s.refusals) checks.push({ check: 'module', ok: false, detail: `${r.specifier}: ${r.reason}` });
      if (s.enablement.endpoint) {
        checks.push({ check: 'endpoint', ok: true, detail: 'COGNIUM_ENDPOINT is set (not contacted: doctor opens no connection)' });
      }
      const ok = checks.every((c) => c.ok);
      if (opts.json) {
        process.stdout.write(JSON.stringify({ ...s, checks, ok }, null, 2) + '\n');
      } else {
        const lines = statusLines(s);
        for (const c of checks) lines.push(`${c.ok ? 'ok  ' : 'FAIL'} ${c.check}: ${termSafeLine(c.detail)}`);
        process.stdout.write(lines.join('\n') + '\n');
      }
      process.exitCode = ok ? EXIT.ok : EXIT.usage;
    });
}
