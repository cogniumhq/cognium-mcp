/**
 * `deps [path]` — known advisories in the project's dependencies, the same
 * answer as the MCP tool `analyze_dependencies` (it calls that tool's
 * handler). Offline: it reads an OSV snapshot you supply.
 *
 * `deps snapshot` — fetch that snapshot. It is the one base command that
 * opens a network connection (contract §4.7), and it says so before it does.
 */
import type { Command } from 'commander';
import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { termSafe, termSafeLine } from '../engine/utils/term-safe.js';
import { callServerTool } from '../mcp-client.js';
import { unzipFlat } from '../unzip.js';
import { EXIT } from '../exit-codes.js';

const OSV_ECOSYSTEM: Record<string, string> = { maven: 'Maven', npm: 'npm' };
export const OSV_BASE = 'https://osv-vulnerabilities.storage.googleapis.com';

interface DepsOpts {
  format?: string;
  output?: string;
  advisoryDb?: string;
  advisoryDbNpm?: string;
  baseline?: string;
  ecosystem?: string;
  includeDev?: boolean;
}

function textReport(s: Record<string, unknown>): string {
  const matches = (s.matches as Array<Record<string, unknown>> | undefined) ?? [];
  const deps = (s.dependencies as unknown[] | undefined) ?? [];
  const lines = [`${deps.length} dependenc${deps.length === 1 ? 'y' : 'ies'}, ${matches.length} advisory match${matches.length === 1 ? '' : 'es'}`];
  for (const m of matches) {
    const id = String((m.advisory as { id?: unknown } | undefined)?.id ?? m.id ?? m.advisory_id ?? '?');
    const pkg = String(m.name ?? m.package ?? '');
    const ver = String(m.version ?? '');
    lines.push(`  ${termSafe(`${id}  ${pkg}${ver ? `@${ver}` : ''}`)}`);
  }
  return lines.join('\n');
}

export function registerDepsCommand(program: Command): void {
  const deps = program
    .command('deps [path]')
    .description('known advisories in Maven, Gradle and npm dependencies, from an OSV snapshot (same answer as MCP analyze_dependencies)')
    .option('-f, --format <format>', 'text|json', 'text')
    .option('-o, --output <file>', 'write to a file instead of stdout')
    .option('--advisory-db <dir>', 'the Maven OSV snapshot [default: <path>/.cognium/advisory/osv-maven]')
    .option('--advisory-db-npm <dir>', 'the npm OSV snapshot [default: <path>/.cognium/advisory/osv-npm]')
    .option('--baseline <dir>', 'a tree before the change: also report advisories removed, added and left')
    .option('--ecosystem <list>', 'maven,npm [default: maven, and npm when its snapshot is there]')
    .option('--include-dev', 'include dev and test dependencies')
    .action(async (path: string | undefined, opts: DepsOpts) => {
      if (opts.format !== 'text' && opts.format !== 'json') {
        process.stderr.write(`cognium deps: unknown format '${opts.format}' (expected text|json)\n`);
        process.exitCode = EXIT.usage;
        return;
      }
      const ecosystems = opts.ecosystem?.split(',').map((e) => e.trim()).filter(Boolean);
      if (ecosystems?.length === 0) {
        process.stderr.write(`cognium deps: --ecosystem names no ecosystem (expected maven,npm)\n`);
        process.exitCode = EXIT.usage;
        return;
      }
      for (const e of ecosystems ?? []) {
        if (!(e in OSV_ECOSYSTEM)) {
          process.stderr.write(`cognium deps: unknown ecosystem '${e}' (expected maven,npm)\n`);
          process.exitCode = EXIT.usage;
          return;
        }
      }
      const args: Record<string, unknown> = { project_root: resolve(path ?? '.') };
      if (opts.advisoryDb || opts.advisoryDbNpm) {
        args.advisory_dbs = {
          ...(opts.advisoryDb ? { maven: resolve(opts.advisoryDb) } : {}),
          ...(opts.advisoryDbNpm ? { npm: resolve(opts.advisoryDbNpm) } : {}),
        };
      }
      if (opts.baseline) args.baseline_root = resolve(opts.baseline);
      if (ecosystems) args.ecosystems = ecosystems;
      if (opts.includeDev) args.include_dev = true;
      const r = await callServerTool('analyze_dependencies', args);
      if (r.isError || !r.structured) {
        process.stderr.write(`cognium deps: ${termSafeLine(r.text || 'analysis failed')}${/advisory_db.* not found/.test(r.text) ? ' (fetch one with: cognium deps snapshot)' : ''}\n`);
        process.exitCode = EXIT.usage;
        return;
      }
      const body = opts.format === 'json' ? JSON.stringify(r.structured, null, 2) : textReport(r.structured);
      if (opts.output) writeFileSync(opts.output, body + '\n');
      else process.stdout.write(body + '\n');
      const matches = (r.structured.matches as unknown[] | undefined) ?? [];
      process.exitCode = matches.length > 0 ? EXIT.findings : EXIT.ok;
    });

  deps
    .command('snapshot [path]')
    .description('download the OSV advisory snapshot into <path>/.cognium/advisory (the one base command that uses the network)')
    .option('--ecosystem <list>', 'maven,npm [default: maven,npm]')
    .option('--out <dir>', 'target directory [default: <path>/.cognium/advisory]')
    .action(async (path: string | undefined, _opts: unknown, cmd: Command) => {
      // The parent `deps` also declares --ecosystem, so commander gives it the value.
      const opts = cmd.optsWithGlobals() as { ecosystem?: string; out?: string };
      const root = resolve(path ?? '.');
      const outRoot = resolve(opts.out ?? join(root, '.cognium', 'advisory'));
      const ecos = (opts.ecosystem ?? 'maven,npm').split(',').map((e) => e.trim()).filter(Boolean);
      for (const eco of ecos) {
        if (!OSV_ECOSYSTEM[eco]) {
          process.stderr.write(`cognium deps snapshot: unknown ecosystem '${eco}' (expected maven,npm)\n`);
          process.exitCode = EXIT.usage;
          return;
        }
      }
      for (const eco of ecos) {
        const osv = OSV_ECOSYSTEM[eco];
        const url = `${OSV_BASE}/${osv}/all.zip`;
        process.stderr.write(`cognium deps snapshot: downloading ${url} (network)\n`);
        const res = await fetch(url);
        if (!res.ok) {
          process.stderr.write(`cognium deps snapshot: ${url} answered ${res.status}\n`);
          process.exitCode = EXIT.usage;
          return;
        }
        const dir = join(outRoot, `osv-${eco}`);
        const n = unzipFlat(Buffer.from(await res.arrayBuffer()), dir, (name) => name.endsWith('.json'));
        process.stderr.write(`cognium deps snapshot: ${n} records in ${dir}\n`);
      }
    });
}
