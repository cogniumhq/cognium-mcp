/**
 * cognium-mcp#162, through both doors: the server (stdio, as a client runs it)
 * and the `cognium` CLI scan the three subjects of
 * `tests/fixtures/flow-severity.ts` and must give each tagged flow the same
 * severity and the same tags. Before #162 the server said critical / critical
 * / medium where the CLI says medium / medium / low.
 *
 * Which server and CLI: the built workspace by default; `CONFORMANCE_SERVER`
 * and `CONFORMANCE_CLI` take a command line instead, as in
 * `security-findings.conformance.ts`.
 */

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { FLOW_SEVERITY_CASES, writeFlowSeveritySubjects } from '../fixtures/flow-severity.js';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = resolve(here, '..', '..');
const SERVER_BIN = resolve(pkgRoot, 'dist/bin.js');
const CLI_BIN = resolve(pkgRoot, '..', 'cli', 'dist', 'bin.js');

function command(envVar: string, bin: string): { command: string; args: string[] } {
  const custom = process.env[envVar]?.trim();
  if (custom) {
    const [cmd, ...args] = custom.split(/\s+/);
    return { command: cmd, args };
  }
  if (!existsSync(bin)) throw new Error(`${bin} is missing: run \`npm run build\` at the repository root first`);
  return { command: process.execPath, args: [bin] };
}

interface CliVuln { type: string; line: number; severity: string; tags?: string[] }
interface CliReport { results: Array<{ file: string; vulnerabilities: CliVuln[] }> }

function cliScan(root: string): CliReport {
  const { command: cmd, args } = command('CONFORMANCE_CLI', CLI_BIN);
  const r = spawnSync(cmd, [...args, 'scan', root, '-f', 'json', '-q'], {
    encoding: 'utf8',
    env: { ...process.env, COGNIUM_CLI_MODULES: 'none', NO_COLOR: '1' },
    maxBuffer: 64 * 1024 * 1024,
    timeout: 300_000,
  });
  // 0: no findings; 1: findings. Anything else is a failed run.
  if (r.status !== 0 && r.status !== 1) throw new Error(`cognium scan exited ${r.status}: ${r.stderr}`);
  return JSON.parse(r.stdout) as CliReport;
}

let root: string;
let dirs: ReturnType<typeof writeFlowSeveritySubjects>;
let client: Client;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'cognium-conformance-flow-severity-'));
  dirs = writeFlowSeveritySubjects(root);
  const { command: cmd, args } = command('CONFORMANCE_SERVER', SERVER_BIN);
  const transport = new StdioClientTransport({
    command: cmd,
    args,
    env: {
      PATH: process.env.PATH ?? '',
      HOME: process.env.HOME ?? tmpdir(),
      COGNIUM_CONFIG_DIR: '/nonexistent/cognium-conformance',
      COGNIUM_MCP_MODULES: 'none',
      ...(process.env.npm_config_cache ? { npm_config_cache: process.env.npm_config_cache } : {}),
    },
    stderr: 'pipe',
  });
  client = new Client({ name: 'cognium-conformance', version: '0' }, { capabilities: { roots: {} } });
  client.setRequestHandler('roots/list', async () => ({ roots: [{ uri: pathToFileURL(root).href, name: 'flow-severity' }] }));
  await client.connect(transport);
}, 300_000);

afterAll(async () => {
  await client?.close();
  rmSync(root, { recursive: true, force: true });
});

describe('a tagged taint flow: one severity through the server and the CLI (cognium-mcp#162)', () => {
  for (const c of FLOW_SEVERITY_CASES) {
    it(`${c.name}: ${c.sinkType} at line ${c.sinkLine} is ${c.expected} in both`, async () => {
      const file = join(dirs[c.name], c.file);

      const cli = cliScan(dirs[c.name]);
      const vuln = cli.results.find(r => r.file === file)?.vulnerabilities
        .find(v => v.type === c.sinkType && v.line === c.sinkLine);
      expect(vuln, JSON.stringify(cli.results)).toBeDefined();

      const r = (await client.callTool({ name: 'scan', arguments: { path: dirs[c.name] } }, { timeout: 120_000 })) as {
        isError?: boolean;
        structuredContent?: { taintFlows: Array<{ file: string; sink_type: string; sink_line: number; severity: string; tags?: string[] }> };
        content: Array<{ text?: string }>;
      };
      expect(r.isError).toBeFalsy();
      const answer = r.structuredContent ?? JSON.parse(r.content.map(x => x.text ?? '').join(''));
      const flow = answer.taintFlows.find((f: { file: string; sink_type: string; sink_line: number }) =>
        f.file === file && f.sink_type === c.sinkType && f.sink_line === c.sinkLine);
      expect(flow, JSON.stringify(answer.taintFlows)).toBeDefined();

      expect(vuln!.severity).toBe(c.expected);
      expect(flow.severity).toBe(vuln!.severity);
      expect(flow.tags).toContain(c.tag);
      expect(vuln!.tags).toContain(c.tag);
    }, 300_000);
  }
});
