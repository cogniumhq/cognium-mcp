/**
 * Every floor tool, called by a real MCP client over stdio.
 *
 * `@modelcontextprotocol/client` spawns the built server, offers the
 * fixture directories as its MCP roots (as Claude Code does), and calls each
 * of the eighteen tools four ways:
 *
 *   (a) a valid call on a fixture project: the answer validates against the
 *       tool's declared `outputSchema` and says what the fixture holds;
 *   (b) bad parameters — a required one missing, one of the wrong type, one
 *       the tool does not know: an `isError` result or the answer to the
 *       call without it, never a crash, a protocol error or a hang;
 *   (c) each path argument pointed outside the allowed roots: refused with
 *       the documented one-line error, naming the argument;
 *   (d) the repository's rules for an answer: `provenance: "deterministic"`
 *       last, and one answer — a second server process gives the same
 *       bytes for the same call.
 *
 * The table of calls is `tool-cases.ts`. One server serves the whole file;
 * a second one is started only for the one-answer comparison.
 */

import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import type { Tool } from '@modelcontextprotocol/client';
import {
  FX,
  FLOOR_TOOLS,
  call,
  comparable,
  connect,
  ensureBuilt,
  expectToolError,
  expectValidAnswer,
  listTools,
  minimalJar,
  tempDir,
  writeFiles,
  type Session,
  type ToolResult,
} from './helpers.js';
import { TOOL_CASES, type CaseContext } from './tool-cases.js';

/** Escape every regular-expression metacharacter, backslash included. */
const escapeRegExp = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

let session: Session;
let second: Session;
let tools: Map<string, Tool>;
let ctx: CaseContext;
const cleanup: Array<() => void> = [];
/** The valid answers of the first session, by tool, for the comparisons below. */
const answers = new Map<string, ToolResult>();

beforeAll(async () => {
  ensureBuilt();
  // Where the test writes what it needs at run time (the jar), offered as a
  // root; and a directory that exists but is offered as no root.
  const work = tempDir('cognium-e2e-work-');
  const outside = tempDir('cognium-e2e-outside-');
  cleanup.push(work.remove, outside.remove);
  writeFiles(work.path, {
    'parsekit-1.2.0.jar': minimalJar(['META-INF/MANIFEST.MF', 'org/example/e2e/parsekit/Parser.class']),
  });
  writeFiles(outside.path, { 'p.jar': minimalJar(['x/Y.class']), 'tree.txt': 'x:y:jar:1\n' });

  const roots = [FX.root, work.path];
  [session, second] = await Promise.all([connect({ roots }), connect({ roots })]);
  tools = await listTools(session);

  const scan = await call(session, 'scan', { path: FX.typescript });
  const findings = (scan.structuredContent as { findings: Array<{ id: string }> }).findings;
  ctx = { findingId: findings[0].id, jarPath: `${work.path}/parsekit-1.2.0.jar`, outside: outside.path };
}, 120_000);

afterAll(async () => {
  await Promise.all([session?.close(), second?.close()]);
  for (const fn of cleanup) fn();
});

describe('the table', () => {
  it('has one row per listed tool, and the server lists the eighteen', () => {
    expect([...tools.keys()].sort()).toEqual([...FLOOR_TOOLS]);
    expect(TOOL_CASES.map((c) => c.name).sort()).toEqual([...FLOOR_TOOLS]);
  });
});

describe.each(TOOL_CASES)('$name', (tc) => {
  const tool = () => tools.get(tc.name)!;

  it(`(a) answers a valid call on ${tc.label}, valid against its outputSchema`, async () => {
    const r = await call(session, tc.name, tc.valid(ctx));
    const answer = await expectValidAnswer(tool(), r);
    tc.check?.(answer, ctx);
    answers.set(tc.name, r);
  });

  it.runIf(tc.missing !== null)(`(b) refuses a call without \`${tc.missing}\`, as a tool error`, async () => {
    const args = { ...tc.valid(ctx) };
    delete args[tc.missing!];
    const r = await call(session, tc.name, args);
    expectToolError(r, new RegExp(`^Input validation error: Invalid arguments for tool ${tc.name}: ${tc.missing}: `));
  });

  it(`(b) refuses \`${tc.wrongType[0]}\` of the wrong type, as a tool error`, async () => {
    const [field, value] = tc.wrongType;
    const r = await call(session, tc.name, { ...tc.valid(ctx), [field]: value });
    expectToolError(r, new RegExp(`^Input validation error: Invalid arguments for tool ${tc.name}: ${field}: `));
  });

  it('(b) ignores an argument it does not know, and answers as without it', async () => {
    const r = await call(session, tc.name, { ...tc.valid(ctx), e2e_unknown_argument: 'ignored' });
    await expectValidAnswer(tool(), r);
    if (!tc.stateful) {
      const plain = await call(session, tc.name, tc.valid(ctx));
      expect(comparable(r)).toBe(comparable(plain));
    }
  });

  it.runIf(tc.outside.length > 0).each(tc.outside.map(([arg, args]) => ({ arg, args })))(
    '(c) refuses `$arg` outside the allowed roots',
    async ({ arg, args }) => {
      const r = await call(session, tc.name, args(ctx));
      expectToolError(r, new RegExp(`^Error: \`${escapeRegExp(arg)}\` is outside the allowed roots: `));
    },
  );

  it.runIf(tc.outside.length > 0)('(c) refuses a `..` path that would climb out of a root', async () => {
    const [arg, args] = tc.outside[0];
    const climbing = JSON.parse(JSON.stringify(args(ctx)).replaceAll(ctx.outside, `${FX.root}/../../..`)) as Record<
      string,
      unknown
    >;
    const r = await call(session, tc.name, climbing);
    expectToolError(r, new RegExp(`^Error: \`${escapeRegExp(arg)}\` contains a \`\\.\\.\` segment`));
  });

  it.skipIf(tc.stateful === true)('(d) gives the same answer from a second server process (one answer)', async () => {
    const first = answers.get(tc.name) ?? (await call(session, tc.name, tc.valid(ctx)));
    const again = await call(second, tc.name, tc.valid(ctx));
    expect(comparable(again)).toBe(comparable(first));
  });
});

describe('answers that depend on a scan', () => {
  it('explain_finding refuses an id no scan returned, as a tool error', async () => {
    const r = await call(session, 'explain_finding', { project_root: FX.typescript, finding_id: 'no-such-finding' });
    expectToolError(r, /^Error: Finding not found/);
  });

  it('every language fixture gets a dead-code answer naming its one unreached helper', async () => {
    const expected = {
      python: ['python', 'unreached_discount'],
      go: ['go', 'unreachedDiscount'],
      typescript: ['typescript', 'unreachedHelper'],
    } as const;
    for (const [fixture, [language, name]] of Object.entries(expected)) {
      const r = await call(session, 'find_dead_code', { project_root: FX[fixture as keyof typeof expected] });
      const a = (await expectValidAnswer(tools.get('find_dead_code')!, r)) as Record<string, any>;
      expect(a.language, fixture).toBe(language);
      expect(a.summary.dead, fixture).toBe(1);
      const dead = (a.facts as Array<{ verdict: string }>).filter((f) => f.verdict === 'dead');
      expect(JSON.stringify(dead), fixture).toContain(name);
    }
  });

  it('analyze_dependencies matches the npm lockfile against the npm snapshot', async () => {
    const r = await call(session, 'analyze_dependencies', { project_root: FX.typescript });
    const a = (await expectValidAnswer(tools.get('analyze_dependencies')!, r)) as Record<string, any>;
    expect(a.coverage).toEqual({ ecosystemsSeen: ['npm'], ecosystemsCovered: ['npm'], notCovered: [] });
    expect(a.matches).toHaveLength(1);
    expect(a.matches[0]).toMatchObject({ name: 'e2e-fixture-widget', version: '2.1.0' });
    expect(a.matches[0].advisory.id).toBe('TEST-E2E-NPM-0001');
  });
});
