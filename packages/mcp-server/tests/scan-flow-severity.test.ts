/**
 * cognium-mcp#162: `scan` reports a per-file taint flow at the severity the
 * CLI gives it. The CLI lowers a flow's severity for three tags
 * (`applyTagSeverityDowngrade` in packages/cli/src/engine/formatters.ts); the
 * server used the sink type's severity alone, and never saw the React 19 tag
 * at all because it did not hand the engine the project's npm manifest.
 */

import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { ProjectCache } from '../src/cache.js';
import type { ToolContext } from '../src/tools/types.js';
import { makeScanHandler } from '../src/tools/scan.js';
import {
  applyTagSeverityDowngrade, flowSeverity, ARGV_NO_SHELL_TAG, LIBRARY_API_SURFACE_TAG,
} from '../src/util/flow-severity.js';
import { manifestsKey, nearestNpmManifestFiles, nearestNpmManifests } from '../src/util/npm-manifests.js';
import { RootGuard, withGuard, UNCONFINED } from '../src/roots.js';
import { buildServer } from '../src/server.js';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { FLOW_SEVERITY_CASES, reactPackageJson, writeFlowSeveritySubjects } from './fixtures/flow-severity.js';

interface ToolResultLike { content: Array<{ text: string }>; isError?: boolean }
interface Flow { file: string; sink_type: string; sink_line: number; severity: string; tags?: string[] }
const parse = (r: unknown): { taintFlows: Flow[]; cacheHit: boolean } =>
  JSON.parse((r as ToolResultLike).content[0].text);

let root: string;
let dirs: ReturnType<typeof writeFlowSeveritySubjects>;
let ctx: ToolContext;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'cognium-mcp-flow-severity-'));
  dirs = writeFlowSeveritySubjects(root);
  ctx = { cache: new ProjectCache(8) };
});

afterAll(() => {
  rmSync(root, { recursive: true, force: true });
  ctx.cache.clear();
});

const flowOf = (flows: Flow[], c: (typeof FLOW_SEVERITY_CASES)[number]): Flow | undefined =>
  flows.find(f => f.file === join(dirs[c.name], c.file) && f.sink_type === c.sinkType && f.sink_line === c.sinkLine);

describe('scan: a flow\'s severity follows its tags, as in the CLI', () => {
  for (const c of FLOW_SEVERITY_CASES) {
    it(`${c.name}: ${c.sinkType} is ${c.expected}, tagged ${c.tag}`, async () => {
      const out = parse(await makeScanHandler(ctx)({ path: dirs[c.name] }));
      const flow = flowOf(out.taintFlows, c);
      expect(flow, JSON.stringify(out.taintFlows)).toBeDefined();
      expect(flow!.tags).toContain(c.tag);
      expect(flow!.severity).toBe(c.expected);
    }, 60_000);

    it(`${c.name}: the severity filter selects it at ${c.expected}, not at ${c.ruleSeverity}`, async () => {
      const at = parse(await makeScanHandler(ctx)({ path: dirs[c.name], severity: [c.expected] }));
      expect(flowOf(at.taintFlows, c)).toBeDefined();
      const before = parse(await makeScanHandler(ctx)({ path: dirs[c.name], severity: [c.ruleSeverity] }));
      expect(flowOf(before.taintFlows, c)).toBeUndefined();
    }, 60_000);
  }
});

describe('scan: the npm manifest reaches the engine', () => {
  it('React 18: the JSX href flow keeps its sink type\'s severity and has no React 19 tag', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cognium-mcp-react18-'));
    try {
      const sub = writeFlowSeveritySubjects(dir).react19;
      writeFileSync(join(sub, 'package.json'), reactPackageJson('^18.3.1'), 'utf8');
      const c = FLOW_SEVERITY_CASES.find(x => x.name === 'react19')!;
      const out = parse(await makeScanHandler({ cache: new ProjectCache(2) })({ path: sub }));
      const flow = out.taintFlows.find(f => f.file === join(sub, c.file) && f.sink_line === c.sinkLine);
      expect(flow).toBeDefined();
      expect(flow!.tags ?? []).not.toContain(c.tag);
      expect(flow!.severity).toBe(c.ruleSeverity);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it('a changed package.json refreshes a cached answer; an unchanged one is a cache hit', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cognium-mcp-react-bump-'));
    try {
      const sub = writeFlowSeveritySubjects(dir).react19;
      const c = FLOW_SEVERITY_CASES.find(x => x.name === 'react19')!;
      const local: ToolContext = { cache: new ProjectCache(2) };
      const sev = (o: ReturnType<typeof parse>) =>
        o.taintFlows.find(f => f.file === join(sub, c.file) && f.sink_line === c.sinkLine)?.severity;

      const first = parse(await makeScanHandler(local)({ path: sub }));
      expect(sev(first)).toBe('low');
      const again = parse(await makeScanHandler(local)({ path: sub }));
      expect(again.cacheHit).toBe(true);

      writeFileSync(join(sub, 'package.json'), reactPackageJson('^18.3.1'), 'utf8');
      const after = parse(await makeScanHandler(local)({ path: sub }));
      expect(after.cacheHit).toBe(false);
      expect(sev(after)).toBe('medium');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);
});

describe('applyTagSeverityDowngrade: the CLI\'s policy', () => {
  it('React 19 href goes to low whatever the severity', () => {
    for (const s of ['critical', 'high', 'medium', 'low'] as const) {
      expect(applyTagSeverityDowngrade(s, ['react-19:javascript-url-blocked'])).toBe('low');
    }
  });

  it('library API surface and argv without a shell cap at medium and never raise', () => {
    for (const tag of [LIBRARY_API_SURFACE_TAG, ARGV_NO_SHELL_TAG]) {
      expect(applyTagSeverityDowngrade('critical', [tag])).toBe('medium');
      expect(applyTagSeverityDowngrade('high', [tag])).toBe('medium');
      expect(applyTagSeverityDowngrade('medium', [tag])).toBe('medium');
      expect(applyTagSeverityDowngrade('low', [tag])).toBe('low');
    }
  });

  it('no tags, or other tags, change nothing', () => {
    expect(applyTagSeverityDowngrade('critical', undefined)).toBe('critical');
    expect(applyTagSeverityDowngrade('high', [])).toBe('high');
    expect(applyTagSeverityDowngrade('critical', ['tool-arguments:local-input'])).toBe('critical');
  });

  it('flowSeverity starts from the sink type\'s rule, high when the type is unknown', () => {
    expect(flowSeverity({ sink_type: 'command_injection' })).toBe('critical');
    expect(flowSeverity({ sink_type: 'command_injection', tags: [ARGV_NO_SHELL_TAG] })).toBe('medium');
    expect(flowSeverity({ sink_type: 'no_such_sink_type' })).toBe('high');
  });
});

describe('nearestNpmManifests', () => {
  it('finds the package.json above a folder and stops at .git; none gives no context', () => {
    const sub = dirs.react19;
    const found = nearestNpmManifests(join(sub, 'src'));
    expect(found?.js.packageJson).toContain('"react": "^19.0.0"');
    expect(nearestNpmManifests(dirs.argv)).toBeUndefined();
    expect(manifestsKey(undefined)).toBe('');
    expect(manifestsKey(nearestNpmManifestFiles(sub))).toContain(join(sub, 'package.json'));
  });
});

/**
 * The manifest walk is held to the call's allowed roots (the Actions
 * reviewer's question on cognium-mcp#177). The React 19 subject scanned at
 * its `src/` has its `package.json` one folder up: read when the roots hold
 * that folder, never when they stop at `src/`.
 */
describe('scan: the npm manifest walk stays inside the allowed roots', () => {
  const c = FLOW_SEVERITY_CASES.find(x => x.name === 'react19')!;
  let subj: string;
  let src: string;
  beforeAll(() => {
    subj = realpathSync(dirs.react19);
    src = join(subj, 'src');
  });
  const flowIn = (out: ReturnType<typeof parse>) =>
    out.taintFlows.find(f => f.file === join(subj, c.file) && f.sink_line === c.sinkLine);
  const scanUnder = async (guard: RootGuard | undefined, path: string) => {
    const handler = makeScanHandler({ cache: new ProjectCache(2) });
    return parse(await (guard ? withGuard(guard, () => handler({ path })) : handler({ path })));
  };

  it('outside a tool call the walk is the CLI\'s: the manifest above src/ is read', async () => {
    const flow = flowIn(await scanUnder(undefined, src));
    expect(flow?.tags).toContain(c.tag);
    expect(flow?.severity).toBe(c.expected);
  }, 60_000);

  it('unconfined (\'*\'): the same', async () => {
    const flow = flowIn(await scanUnder(new RootGuard(UNCONFINED), src));
    expect(flow?.tags).toContain(c.tag);
    expect(flow?.severity).toBe(c.expected);
  }, 60_000);

  it('roots that hold the manifest\'s folder: read', async () => {
    const flow = flowIn(await scanUnder(new RootGuard([subj]), src));
    expect(flow?.tags).toContain(c.tag);
    expect(flow?.severity).toBe(c.expected);
  }, 60_000);

  it('roots that stop at src/: not read, so no React 19 tag and the sink type\'s severity', async () => {
    const flow = flowIn(await scanUnder(new RootGuard([src]), src));
    expect(flow).toBeDefined();
    expect(flow!.tags ?? []).not.toContain(c.tag);
    expect(flow!.severity).toBe(c.ruleSeverity);
  }, 60_000);

  it('through a server confined to src/: the same', async () => {
    const server = buildServer({ allowedRoots: [src] });
    const [a, b] = InMemoryTransport.createLinkedPair();
    await server.connect(b);
    const client = new Client({ name: 'manifest-walk', version: '0' });
    await client.connect(a);
    try {
      const r = await client.callTool({ name: 'scan', arguments: { path: src } });
      const flow = flowIn(parse(r));
      expect(flow).toBeDefined();
      expect(flow!.tags ?? []).not.toContain(c.tag);
      expect(flow!.severity).toBe(c.ruleSeverity);
    } finally {
      await client.close();
    }
  }, 60_000);

  it('a package.json in the tree that is a symlink out of the roots is not read', async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'cognium-mcp-manifest-link-')));
    try {
      const sub = writeFlowSeveritySubjects(dir).react19;
      const inner = join(sub, 'src');
      symlinkSync(join(sub, 'package.json'), join(inner, 'package.json'));
      const at = (f: Flow | undefined) => f?.severity;
      const find = (out: ReturnType<typeof parse>) =>
        out.taintFlows.find(f => f.file === join(sub, c.file) && f.sink_line === c.sinkLine);
      // Control: outside a tool call the link is followed, as the CLI follows it.
      expect(at(find(await scanUnder(undefined, inner)))).toBe(c.expected);
      expect(at(find(await scanUnder(new RootGuard([inner]), inner)))).toBe(c.ruleSeverity);
      expect(nearestNpmManifestFiles(inner, inner)).toBeUndefined();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it('nearestNpmManifestFiles with a bound climbs no higher than it; a start outside it finds nothing', () => {
    expect(nearestNpmManifestFiles(src, src)).toBeUndefined();
    expect(nearestNpmManifestFiles(src, subj)?.packageJson?.path).toBe(join(subj, 'package.json'));
    expect(nearestNpmManifestFiles(subj, src)).toBeUndefined();
    expect(nearestNpmManifestFiles(src)?.packageJson?.path).toBe(join(subj, 'package.json'));
  });
});
