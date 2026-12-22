/**
 * Shared pieces of the client-level end-to-end suite.
 *
 * Every test in `tests/e2e/` talks to the server the way an MCP client does:
 * `@modelcontextprotocol/client` spawns the built `dist/bin.js` over stdio,
 * negotiates, and calls tools. Nothing here imports from `src/`, so what is
 * asserted is what a client sees on the wire, from the build that ships.
 */

import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { expect } from 'vitest';
import { Client, fromJsonSchema, type Tool } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';

const here = dirname(fileURLToPath(import.meta.url));
export const pkgRoot = resolve(here, '..', '..');
export const BIN = resolve(pkgRoot, 'dist/bin.js');

/** The fixture projects, as real paths (a symlinked checkout would otherwise read as outside its own roots). */
const E2E = realpathSync(resolve(here, '..', 'fixtures', 'e2e'));
export const FX = {
  root: E2E,
  typescript: join(E2E, 'typescript'),
  typescriptBase: join(E2E, 'typescript-base'),
  java: join(E2E, 'java'),
  python: join(E2E, 'python'),
  go: join(E2E, 'go'),
} as const;

/** The eighteen tools of the floor, sorted. The tool list is the API: a change here is a version decision. */
export const FLOOR_TOOLS = [
  'analyze_dependencies',
  'attack_surface_summary',
  'check_sanitizer',
  'dependency_calls',
  'describe_sink',
  'describe_source',
  'diff_stable_ids',
  'explain_finding',
  'find_callees',
  'find_callers',
  'find_dead_code',
  'find_similar',
  'list_entry_points',
  'list_reachable_sinks',
  'refresh',
  'removal_reach',
  'scan',
  'taint_paths',
] as const;

/** Per call: a hang fails the test with this, rather than running into vitest's own timeout. */
export const CALL_TIMEOUT_MS = 30_000;

/** Build once per run if the bin is missing; the other stdio suites do the same. */
export function ensureBuilt(): void {
  if (!existsSync(BIN)) execFileSync('npm', ['run', 'build'], { cwd: pkgRoot, stdio: 'pipe' });
}

export interface Session {
  readonly client: Client;
  readonly transport: StdioClientTransport;
  /** What the server wrote to stderr so far. */
  stderr(): string;
  close(): Promise<void>;
}

export interface SessionOptions {
  /**
   * Directories the client offers as MCP roots (`roots/list`), the way Claude
   * Code does. Omitted, the client does not declare the `roots` capability.
   */
  roots?: readonly string[];
  /** `COGNIUM_MCP_ALLOWED_ROOTS`, the way Claude Desktop is configured. */
  allowedRootsEnv?: string;
  /** Extra environment for the server process. */
  env?: Record<string, string>;
}

/**
 * Spawn the built server and connect a real client to it over stdio.
 *
 * The environment is built from scratch, as a client builds it, so a
 * licence token, module specifier or allowed-roots variable on the machine
 * running the tests cannot leak into what is asserted.
 */
export async function connect(opts: SessionOptions = {}): Promise<Session> {
  const env: Record<string, string> = {
    PATH: process.env.PATH ?? '',
    HOME: process.env.HOME ?? tmpdir(),
    // No licence file, no optional module: the floor state.
    COGNIUM_CONFIG_DIR: '/nonexistent/cognium-e2e',
    COGNIUM_MCP_MODULES: 'none',
    ...(opts.allowedRootsEnv !== undefined ? { COGNIUM_MCP_ALLOWED_ROOTS: opts.allowedRootsEnv } : {}),
    ...opts.env,
  };
  const transport = new StdioClientTransport({ command: process.execPath, args: [BIN], env, stderr: 'pipe' });
  let stderr = '';
  transport.stderr?.on('data', (d: Buffer) => {
    stderr += d.toString();
  });

  const client = new Client(
    { name: 'cognium-e2e', version: '0' },
    opts.roots ? { capabilities: { roots: {} } } : undefined,
  );
  if (opts.roots) {
    const roots = opts.roots.map((p, i) => ({ uri: pathToFileURL(p).href, name: `root-${i}` }));
    client.setRequestHandler('roots/list', async () => ({ roots }));
  }
  await client.connect(transport);
  return {
    client,
    transport,
    stderr: () => stderr,
    close: () => client.close(),
  };
}

/** A temporary directory, as a real path, removed by the returned function. */
export function tempDir(prefix: string): { path: string; remove: () => void } {
  const path = realpathSync(mkdtempSync(join(tmpdir(), prefix)));
  return { path, remove: () => rmSync(path, { recursive: true, force: true }) };
}

export function writeFiles(root: string, files: Record<string, string | Uint8Array>): void {
  for (const [p, data] of Object.entries(files)) {
    const full = join(root, p);
    mkdirSync(dirname(full), { recursive: true });
    writeFileSync(full, data);
  }
}

/**
 * A jar holding the named entries, all empty and stored: enough of a zip
 * for a reader that only lists names, which is all `dependency_calls` does.
 */
export function minimalJar(names: readonly string[]): Uint8Array {
  const out: number[] = [];
  const u16 = (n: number) => out.push(n & 0xff, (n >>> 8) & 0xff);
  const u32 = (n: number) => {
    u16(n & 0xffff);
    u16((n >>> 16) & 0xffff);
  };
  const encoded = names.map((n) => new TextEncoder().encode(n));
  const offsets: number[] = [];
  for (const name of encoded) {
    offsets.push(out.length);
    // Local file header: version 2.0, no flags, stored, no time, CRC and sizes 0.
    u32(0x04034b50);
    u16(20);
    u16(0);
    u16(0);
    u32(0);
    u32(0);
    u32(0);
    u32(0);
    u16(name.length);
    u16(0);
    out.push(...name);
  }
  const directoryAt = out.length;
  encoded.forEach((name, i) => {
    // Central directory entry pointing back at the local header.
    u32(0x02014b50);
    u16(20);
    u16(20);
    u16(0);
    u16(0);
    u32(0);
    u32(0);
    u32(0);
    u32(0);
    u16(name.length);
    u16(0);
    u16(0);
    u16(0);
    u16(0);
    u32(0);
    u32(offsets[i]);
    out.push(...name);
  });
  const directorySize = out.length - directoryAt;
  u32(0x06054b50);
  u16(0);
  u16(0);
  u16(names.length);
  u16(names.length);
  u32(directorySize);
  u32(directoryAt);
  u16(0);
  return Uint8Array.from(out);
}

export interface ToolResult {
  content: Array<{ type: string; text?: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
}

export async function call(session: Session, name: string, args: Record<string, unknown>): Promise<ToolResult> {
  return (await session.client.callTool({ name, arguments: args }, { timeout: CALL_TIMEOUT_MS })) as ToolResult;
}

/** The tools as the server lists them, by name. */
export async function listTools(session: Session): Promise<Map<string, Tool>> {
  const { tools } = await session.client.listTools();
  return new Map(tools.map((t) => [t.name, t]));
}

/**
 * Assert a successful answer: not an error, `structuredContent` valid
 * against the tool's declared `outputSchema` (checked here with the SDK's
 * own JSON Schema validator, not only by the client's implicit check), equal
 * to the JSON text, and `provenance: "deterministic"` as its last field.
 */
export async function expectValidAnswer(tool: Tool, r: ToolResult): Promise<Record<string, unknown>> {
  const text = r.content[0]?.text ?? '';
  expect(r.isError, `${tool.name}: ${text}`).toBeFalsy();
  expect(r.structuredContent, `${tool.name}: no structuredContent`).toBeDefined();
  const sc = r.structuredContent!;

  expect(tool.outputSchema, `${tool.name} declares no outputSchema`).toBeDefined();
  const verdict = await fromJsonSchema(tool.outputSchema as never)['~standard'].validate(sc);
  expect('issues' in verdict ? verdict.issues : undefined, `${tool.name}: structuredContent fails its outputSchema`).toBeUndefined();

  expect(r.content).toHaveLength(1);
  expect(r.content[0].type).toBe('text');
  expect(JSON.parse(text)).toEqual(sc);

  expect(sc.provenance).toBe('deterministic');
  expect(Object.keys(sc).at(-1), `${tool.name}: provenance is not the last field`).toBe('provenance');
  expect(Object.keys(JSON.parse(text) as object).at(-1)).toBe('provenance');
  return sc;
}

/**
 * Assert a tool error as the README documents it: a normal result with
 * `isError: true`, one text block, and no `structuredContent`.
 */
export function expectToolError(r: ToolResult, message: RegExp): string {
  const text = r.content[0]?.text ?? '';
  expect(r.isError, `expected an error result, got: ${text.slice(0, 200)}`).toBe(true);
  expect(r.structuredContent).toBeUndefined();
  expect(r.content).toHaveLength(1);
  expect(r.content[0].type).toBe('text');
  expect(text).toMatch(message);
  return text;
}

/**
 * The answer with its wall-clock readings and cache state set aside, as
 * text: the parts two sessions must agree on byte for byte. The readings
 * are the ones `one-answer.test.ts` sets aside: `analysisMs`, and the
 * navigation tools' `timing` block (`parseMs`, `indexMs`, `queryMs`).
 */
export function comparable(r: ToolResult): string {
  const body = JSON.parse(r.content[0]?.text ?? 'null') as Record<string, unknown>;
  delete body.cacheHit;
  return JSON.stringify(body).replace(/("(?:analysisMs|parseMs|indexMs|queryMs)":)\d+(?:\.\d+)?/g, (_m, key: string) => `${key}0`);
}

/** Whether a process id is still alive. */
export function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** Wait until `pid` has exited, or `ms` passes. */
export async function waitForExit(pid: number, ms = 5_000): Promise<boolean> {
  const until = Date.now() + ms;
  while (Date.now() < until) {
    if (!alive(pid)) return true;
    await new Promise((r) => setTimeout(r, 50));
  }
  return !alive(pid);
}
