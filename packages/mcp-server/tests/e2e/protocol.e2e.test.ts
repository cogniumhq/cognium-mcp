/**
 * The protocol as a real MCP client meets it over stdio.
 *
 * `@modelcontextprotocol/client` spawns the built server and checks what
 * every client depends on before it calls a tool: the handshake and its
 * capabilities, the tool and resource lists, what happens to a call the
 * client gives up on, two calls in flight on one session, the allowed roots
 * as each kind of client sets them, and a shutdown that leaves no process
 * behind.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { spawn } from 'node:child_process';
import { readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { ProtocolError, SUPPORTED_PROTOCOL_VERSIONS, fromJsonSchema } from '@modelcontextprotocol/client';
import {
  BIN,
  FX,
  FLOOR_TOOLS,
  call,
  comparable,
  connect,
  ensureBuilt,
  expectToolError,
  expectValidAnswer,
  listTools,
  pkgRoot,
  tempDir,
  waitForExit,
  writeFiles,
  type Session,
} from './helpers.js';

let session: Session;
const clientErrors: Error[] = [];

beforeAll(async () => {
  ensureBuilt();
  session = await connect({ roots: [FX.root] });
  session.client.onerror = (err) => clientErrors.push(err);
}, 60_000);

afterAll(async () => {
  await session?.close();
});

describe('initialize', () => {
  it('names the server and its package version, on a protocol version the client supports', () => {
    const { version } = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8')) as { version: string };
    expect(session.client.getServerVersion()).toMatchObject({ name: '@cognium/mcp-server', version });
    expect(SUPPORTED_PROTOCOL_VERSIONS).toContain(session.client.getNegotiatedProtocolVersion());
  });

  it('declares tools and resources, and reports the floor state: no module loaded or refused', () => {
    const caps = session.client.getServerCapabilities();
    expect(caps?.tools).toBeDefined();
    expect(caps?.resources).toBeDefined();
    // Three-state rule: with no module and no licence, the server is the
    // floor, and says so to the client, not only on stderr.
    const modules = caps?.experimental?.['cognium/modules'] as { loaded: unknown[]; refused: unknown[]; circleIr: string };
    expect(modules).toMatchObject({ loaded: [], refused: [] });
    expect(modules.circleIr).toMatch(/^\d+\.\d+\.\d+$/);
    // Instructions exist only to report a refused or failed module.
    expect(session.client.getInstructions()).toBeUndefined();
  });

  it('writes its startup lines to stderr, naming the floor licence state', () => {
    expect(session.stderr()).toContain('licence floor');
    expect(session.stderr()).toContain('modules none');
    expect(session.stderr()).toContain("paths confined to the client's MCP roots");
  });
});

describe('tools/list', () => {
  it('lists exactly the eighteen floor tools', async () => {
    const tools = await listTools(session);
    expect([...tools.keys()].sort()).toEqual([...FLOOR_TOOLS]);
  });

  it('gives every tool an object inputSchema and an object outputSchema that the validator accepts', async () => {
    for (const tool of (await listTools(session)).values()) {
      expect(tool.inputSchema.type, tool.name).toBe('object');
      expect(tool.outputSchema?.type, tool.name).toBe('object');
      expect(Object.keys(tool.outputSchema?.properties ?? {}), tool.name).toContain('provenance');
      expect(tool.outputSchema?.required, tool.name).toContain('provenance');
      // Both compile: a client that validates arguments or answers can.
      expect(() => fromJsonSchema(tool.inputSchema as never), tool.name).not.toThrow();
      expect(() => fromJsonSchema(tool.outputSchema as never), tool.name).not.toThrow();
      expect(tool.description, tool.name).toBeTruthy();
    }
  });

  it('annotates every tool as local and non-destructive, and all but refresh as read-only', async () => {
    for (const tool of (await listTools(session)).values()) {
      expect(tool.annotations, tool.name).toMatchObject({
        readOnlyHint: tool.name !== 'refresh',
        destructiveHint: false,
        openWorldHint: false,
      });
    }
  });

  it('answers a call to a tool that does not exist with -32602, and keeps serving', async () => {
    const err = await session.client.callTool({ name: 'no_such_tool', arguments: {} }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProtocolError);
    expect((err as ProtocolError).code).toBe(-32602);
    expect((err as Error).message).toContain('no_such_tool');
    const r = await call(session, 'describe_sink', { sink_type: 'xss' });
    expect(r.isError).toBeFalsy();
  });
});

describe('resources', () => {
  const URIS = [
    'cognium://passes',
    'cognium://sanitizer-catalog',
    'cognium://sast-finding-schema',
    'cognium://sink-catalog',
    'cognium://source-catalog',
  ];

  it('lists the five catalogs, and no templates', async () => {
    const { resources } = await session.client.listResources();
    expect(resources.map((r) => r.uri).sort()).toEqual(URIS);
    for (const r of resources) expect(r.mimeType, r.uri).toBeTruthy();
    const { resourceTemplates } = await session.client.listResourceTemplates();
    expect(resourceTemplates).toEqual([]);
  });

  it.each(URIS.filter((u) => u !== 'cognium://passes'))('reads %s as the JSON its listing promises', async (uri) => {
    const listed = (await session.client.listResources()).resources.find((r) => r.uri === uri)!;
    const { contents } = await session.client.readResource({ uri });
    expect(contents).toHaveLength(1);
    expect(contents[0]).toMatchObject({ uri, mimeType: listed.mimeType });
    const text = (contents[0] as { text: string }).text;
    expect(listed.mimeType).toMatch(/json/);
    const parsed = JSON.parse(text) as unknown;
    expect(parsed).toBeTruthy();
    expect(Object.keys(parsed as object).length).toBeGreaterThan(0);
  });

  it('reads cognium://passes as markdown', async () => {
    const { contents } = await session.client.readResource({ uri: 'cognium://passes' });
    expect(contents).toHaveLength(1);
    expect(contents[0]).toMatchObject({ uri: 'cognium://passes', mimeType: 'text/markdown' });
  });

  // BUG (reported, not fixed here): circle-ir 4.28.0 does not ship
  // docs/PASSES.md, so this resource always serves a placeholder,
  // "# PASSES.md unavailable … ENOENT …", carrying the server's own install
  // path, instead of the pass registry its listing describes.
  it.fails('serves the pass registry under cognium://passes, not a placeholder', async () => {
    const { contents } = await session.client.readResource({ uri: 'cognium://passes' });
    const text = (contents[0] as { text: string }).text;
    expect(text).not.toMatch(/unavailable|ENOENT/);
  });

  it('answers a resource that does not exist with -32602', async () => {
    const err = await session.client.readResource({ uri: 'cognium://no-such-resource' }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ProtocolError);
    expect((err as ProtocolError).code).toBe(-32602);
  });
});

describe('a call the client gives up on', () => {
  // The tools run to completion once started (none takes an abort signal),
  // so what is checked is that the session survives a cancelled or timed
  // out call: the client gets its rejection, a late answer to the abandoned
  // request does not break it, and the next call is answered.

  it('rejects an aborted call on the client, and the session keeps serving', async () => {
    const abort = new AbortController();
    const pending = session.client.callTool(
      { name: 'scan', arguments: { path: FX.java, forceRefresh: true } },
      { signal: abort.signal },
    );
    abort.abort('the user moved on');
    await expect(pending).rejects.toThrow();

    const r = await call(session, 'describe_source', { source_type: 'env' });
    expect(r.isError).toBeFalsy();
  });

  it('times a call out on the client, and the session keeps serving', async () => {
    const pending = session.client.callTool(
      { name: 'scan', arguments: { path: FX.typescript, forceRefresh: true } },
      { timeout: 1 },
    );
    await expect(pending).rejects.toThrow(/timed out/i);

    // Give the abandoned scan time to finish and its answer time to arrive.
    await new Promise((r) => setTimeout(r, 500));
    const r = await call(session, 'scan', { path: FX.typescript });
    expect(r.isError).toBeFalsy();
    expect(clientErrors).toEqual([]);
  });
});

describe('two calls in flight on one session', () => {
  it('answers each as it would alone', async () => {
    const calls: Array<[string, Record<string, unknown>]> = [
      ['scan', { path: FX.java, forceRefresh: true }],
      ['find_dead_code', { project_root: FX.go }],
      ['scan', { path: FX.python, forceRefresh: true }],
      ['find_callers', { project_root: FX.java, symbol: 'org.example.e2e.shop.Polite.greet' }],
    ];
    const together = await Promise.all(calls.map(([name, args]) => call(session, name, args)));
    const tools = await listTools(session);
    for (const [i, [name, args]] of calls.entries()) {
      await expectValidAnswer(tools.get(name)!, together[i]);
      const alone = await call(session, name, args);
      expect(comparable(together[i]), name).toBe(comparable(alone));
    }
  });

  it('answers the same project scanned twice at once, the same both times', async () => {
    const args = { path: FX.typescript, forceRefresh: true };
    const [a, b] = await Promise.all([call(session, 'scan', args), call(session, 'scan', args)]);
    expect(a.isError).toBeFalsy();
    expect(comparable(a)).toBe(comparable(b));
  });
});

describe('allowed roots, as each kind of client sets them', () => {
  it('reads only under COGNIUM_MCP_ALLOWED_ROOTS for a client that sends no roots (Claude Desktop)', async () => {
    const s = await connect({ allowedRootsEnv: FX.java });
    try {
      expect((await call(s, 'scan', { path: FX.java })).isError).toBeFalsy();
      expectToolError(
        await call(s, 'scan', { path: FX.typescript }),
        /^Error: `path` is outside the allowed roots: .*Set COGNIUM_MCP_ALLOWED_ROOTS/,
      );
    } finally {
      await s.close();
    }
  });

  it('refuses every path when neither the client nor the environment names a root', async () => {
    const s = await connect();
    try {
      expectToolError(await call(s, 'scan', { path: FX.typescript }), /^Error: `path` is not allowed: .*no allowed roots/);
      // A tool that reads no path is still served.
      expect((await call(s, 'describe_sink', { sink_type: 'xss' })).isError).toBeFalsy();
    } finally {
      await s.close();
    }
  });

  it("narrows the environment's roots to the client's, and never widens them", async () => {
    const narrowed = await connect({ allowedRootsEnv: FX.root, roots: [FX.java] });
    const widened = await connect({ allowedRootsEnv: FX.java, roots: [FX.root] });
    try {
      expect((await call(narrowed, 'scan', { path: FX.java })).isError).toBeFalsy();
      expectToolError(await call(narrowed, 'scan', { path: FX.go }), /^Error: `path` is outside the allowed roots/);
      expectToolError(await call(widened, 'scan', { path: FX.go }), /^Error: `path` is outside the allowed roots/);
    } finally {
      await Promise.all([narrowed.close(), widened.close()]);
    }
  });

  it('refuses a symlink inside a root that leads out of it', async () => {
    const inside = tempDir('cognium-e2e-link-');
    const outside = tempDir('cognium-e2e-target-');
    writeFiles(outside.path, { 'outside.ts': 'export const answer = 42;\n' });
    symlinkSync(outside.path, join(inside.path, 'escape'));
    const s = await connect({ roots: [inside.path] });
    try {
      expectToolError(
        await call(s, 'scan', { path: join(inside.path, 'escape') }),
        /^Error: `path` is outside the allowed roots/,
      );
    } finally {
      await s.close();
      inside.remove();
      outside.remove();
    }
  });
});

describe('shutdown', () => {
  it('leaves no server process behind when the client closes', async () => {
    const s = await connect({ roots: [FX.root] });
    await call(s, 'scan', { path: FX.go });
    const pid = s.transport.pid;
    expect(pid).toBeTypeOf('number');
    await s.close();
    expect(await waitForExit(pid!)).toBe(true);
  });

  it('exits on its own when its stdin closes, with code 0', async () => {
    const child = spawn(process.execPath, [BIN], {
      env: { PATH: process.env.PATH ?? '', COGNIUM_CONFIG_DIR: '/nonexistent/cognium-e2e' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    const exited = new Promise<number | null>((resolve) => child.on('exit', (code) => resolve(code)));
    child.stdin.end();
    const code = await Promise.race([exited, new Promise<'hung'>((r) => setTimeout(() => r('hung'), 10_000))]);
    if (code === 'hung') child.kill('SIGKILL');
    expect(code).toBe(0);
  });
});
