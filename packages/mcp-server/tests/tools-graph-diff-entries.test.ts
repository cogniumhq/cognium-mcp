/**
 * `diff_stable_ids`, and the entry-point index on `list_entry_points`.
 *
 * What is pinned here:
 *   - `diff_stable_ids` gives the engine's `ids@0.1` comparison of two trees
 *     (`diffStableIds`, with `detectMoves` pairing moves and renames): body
 *     changes with both sides, additions, removals, settled moves with their
 *     evidence, unchanged declarations counted only; a parse error on either
 *     side is named; refusals as `removal_reach`'s;
 *   - `list_entry_points` adds the engine's `entry-index@0.1` (`index`, with
 *     `scheme` and the digest `find_dead_code` reports) and leaves every
 *     field it had as it was; a scan route that is the same registration
 *     gains `decl` and `certainty`; where no index can be built,
 *     `indexUnavailable` says why;
 *   - through the server: `diff_stable_ids` is listed, the SDK validates the output
 *     schema, and every root respects the allowed roots.
 */

import { describe, it, expect, beforeAll, afterAll, vi } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync, realpathSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { buildServer } from '../src/server.js';
import {
  makeDiffStableIdsHandler,
  makeFindDeadCodeHandler,
  engineIdentity,
  diffStableIdsInputShape,
} from '../src/tools/graph-facts.js';
import { makeListEntryPointsHandler, listEntryPointsInputShape } from '../src/tools/list-entry-points.js';
import { ProjectCache } from '../src/cache.js';
import { floorEnablement } from '../src/enablement.js';
import type { ToolContext } from '../src/tools/types.js';

// Each call builds the engine's graph of one or two trees; allow for a busy machine.
vi.setConfig({ testTimeout: 30_000 });

const fixtures = resolve(__dirname, 'fixtures');
const base = resolve(fixtures, 'graph-facts', 'base');
const head = resolve(fixtures, 'graph-facts', 'head');

type Result = { content: Array<{ text: string }>; isError?: boolean; structuredContent?: Record<string, unknown> };

function parse(r: Result) {
  expect(r.isError, r.content[0]?.text).toBeFalsy();
  return JSON.parse(r.content[0].text) as Record<string, any>;
}

function write(root: string, files: Record<string, string>): void {
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
}

/** A body long enough for a hash match to settle a move (12 normalized tokens or more). */
const SLUGIFY = [
  'export function slugify(title: string): string {',
  '  const lower = title.toLowerCase().trim();',
  "  const dashed = lower.replace(/[^a-z0-9]+/g, '-');",
  "  return dashed.replace(/^-+|-+$/g, '');",
  '}',
  '',
].join('\n');

let tmp: string;
let moveBase: string;
let moveHead: string;
let renameBase: string;
let renameHead: string;
let app: string;
let broken: string;

beforeAll(() => {
  tmp = realpathSync(mkdtempSync(join(tmpdir(), 'cognium-diff-entries-')));
  moveBase = join(tmp, 'move-base');
  moveHead = join(tmp, 'move-head');
  write(moveBase, {
    'package.json': JSON.stringify({ name: 'm', main: 'src/index.ts' }),
    'src/index.ts': "import { slugify } from './text';\nexport function page(t: string): string {\n  return slugify(t);\n}\n",
    'src/text.ts': SLUGIFY,
  });
  write(moveHead, {
    'package.json': JSON.stringify({ name: 'm', main: 'src/index.ts' }),
    'src/index.ts': "import { slugify } from './strings';\nexport function page(t: string): string {\n  return slugify(t).toUpperCase();\n}\n",
    'src/strings.ts': SLUGIFY,
    'src/added.ts': 'export function fresh(): number {\n  return 1;\n}\n',
  });
  renameBase = join(tmp, 'rename-base');
  renameHead = join(tmp, 'rename-head');
  write(renameBase, { 'src/text.ts': SLUGIFY });
  write(renameHead, { 'src/text.ts': SLUGIFY.replace('slugify', 'toSlug') });
  app = join(tmp, 'app');
  write(app, {
    'package.json': JSON.stringify({ name: 'app', main: 'src/server.js', dependencies: { express: '^4.0.0' } }),
    'src/server.js': [
      "const express = require('express');",
      'const app = express();',
      'const api = express.Router();',
      "api.get('/users', function listUsers(req, res) { res.json([]); });",
      "api.post('/users', function createUser(req, res) { res.json({}); });",
      "function health(req, res) { res.send('ok'); }",
      "app.get('/health', health);",
      "app.use('/api', api);",
      'app.listen(3000);',
      'module.exports = app;',
      '',
    ].join('\n'),
  });
  broken = join(tmp, 'broken');
  write(broken, {
    'src/ok.ts': 'export function ok(): number {\n  return 1;\n}\n',
    'src/bad.ts': 'export function bad( {\n',
  });
});

afterAll(() => {
  rmSync(tmp, { recursive: true, force: true });
});

/** Every file under `dir` with its bytes and mtime: what a read-only call must leave as it was. */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = join(d, e.name);
      if (e.isDirectory()) walk(full);
      else out[full] = `${readFileSync(full, 'base64')} ${statSync(full).mtimeMs}`;
    }
  };
  walk(dir);
  return out;
}

const byName = (items: any[], n: string) => items.find(d => String(d.qualified_name).endsWith(n));

describe('diff_stable_ids', () => {
  it('compares the two trees by stable id, with the engine named', async () => {
    const out = parse(await makeDiffStableIdsHandler()({ project_root: head, baseline_root: base }));
    expect(out.scheme).toBe('ids@0.1');
    expect(out.language).toBe('typescript');
    expect(out.engine).toEqual(engineIdentity());
    expect(out.projectRoot).toBe(head);
    expect(out.baselineRoot).toBe(base);
    expect(out.removed.map((d: any) => d.qualified_name)).toEqual(['src/util:neverCalled']);
    expect(out.added).toEqual([]);
    expect(out.moved).toEqual([]);
    // The module whose body lost a function is the one body change.
    expect(out.changed).toHaveLength(1);
    expect(out.changed[0].id).toBe(out.changed[0].before.id);
    expect(out.changed[0].before.body_hash).not.toBe(out.changed[0].after.body_hash);
    expect(out.renamed).toEqual([]);
    expect(out.summary).toEqual({ unchanged: 4, changed: 1, added: 0, removed: 1, moved: 0, renamed: 0, moveCandidates: 0 });
    expect(out.truncated).toBe(false);
    expect(out.partialFiles).toEqual({ base: [], head: [] });
    expect(out.scope.searched).toEqual({ baseFiles: 2, headFiles: 2, languages: ['typescript', 'javascript'] });
    expect(out.note).toBeUndefined();
    expect(Object.keys(out).at(-1)).toBe('provenance');
    expect(out.provenance).toBe('deterministic');
  });

  it('pairs a moved declaration and keeps it out of added and removed', async () => {
    const out = parse(await makeDiffStableIdsHandler()({ project_root: moveHead, baseline_root: moveBase }));
    const move = out.moved.find((m: any) => m.from.name === 'slugify');
    expect(move).toBeTruthy();
    expect(move.relation).toBe('moved');
    expect(move.evidence).toBe('body-hash');
    expect(move.from.qualified_name).toBe('src/text:slugify');
    expect(move.to.qualified_name).toBe('src/strings:slugify');
    expect(byName(out.removed, ':slugify')).toBeUndefined();
    expect(byName(out.added, ':slugify')).toBeUndefined();
    expect(byName(out.added, 'src/added:fresh')).toBeTruthy();
    expect(byName(out.changed.map((c: any) => c.after), 'src/index:page')).toBeTruthy();
    expect(out.summary.moved).toBe(out.moved.length);
    // A move under the same name is not a rename.
    expect(out.renamed.find((m: any) => m.from.name === 'slugify')).toBeUndefined();
  });

  it('lists a rename in renamed[] as well as in moved[]', async () => {
    const out = parse(await makeDiffStableIdsHandler()({ project_root: renameHead, baseline_root: renameBase }));
    const pair = out.moved.find((m: any) => m.from.name === 'slugify');
    expect(pair).toBeTruthy();
    expect(['renamed', 'moved-renamed']).toContain(pair.relation);
    expect(pair.to.name).toBe('toSlug');
    expect(out.renamed).toContainEqual(pair);
    expect(out.summary.renamed).toBe(out.renamed.length);
    expect(out.renamed.every((m: any) => ['renamed', 'moved-renamed'].includes(m.relation))).toBe(true);
  });

  it('cuts every list at limit and says so; the summary counts everything', async () => {
    const out = parse(await makeDiffStableIdsHandler()({ project_root: moveHead, baseline_root: moveBase, limit: 1 }));
    expect(out.truncated).toBe(true);
    for (const k of ['changed', 'added', 'removed', 'moved', 'renamed', 'moveCandidates']) expect(out[k].length).toBeLessThanOrEqual(1);
    expect(out.summary.added).toBeGreaterThan(1);
  });

  it('names a file that did not parse, with a note', async () => {
    const out = parse(await makeDiffStableIdsHandler()({ project_root: broken, baseline_root: moveBase }));
    expect(out.partialFiles.head.map((p: any) => p.file)).toEqual(['src/bad.ts']);
    expect(out.partialFiles.base).toEqual([]);
    expect(out.note).toMatch(/did not parse/);
  });

  it('refuses the same tree twice, overlapping trees, a missing root and a language with no files', async () => {
    const h = makeDiffStableIdsHandler();
    const same = (await h({ project_root: base, baseline_root: base })) as Result;
    expect(same.isError).toBe(true);
    expect(same.content[0].text).toMatch(/same directory/);
    const overlap = (await h({ project_root: resolve(fixtures, 'graph-facts'), baseline_root: base })) as Result;
    expect(overlap.content[0].text).toMatch(/overlap/);
    const missing = (await h({ project_root: join(tmp, 'nope'), baseline_root: base })) as Result;
    expect(missing.content[0].text).toMatch(/does not exist/);
    const none = (await h({ project_root: head, baseline_root: base, language: 'java' })) as Result;
    expect(none.content[0].text).toMatch(/no Java files/);
  });

  it('refuses a tree at the file cap', async () => {
    const r = (await makeDiffStableIdsHandler({ maxFiles: 1 })({ project_root: head, baseline_root: base })) as Result;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/or more TypeScript\/JavaScript files/);
  });

  it('reads Java, Python and Go trees in the same shape', async () => {
    for (const lang of ['java', 'python', 'go'] as const) {
      const dir = resolve(fixtures, `graph-facts-${lang}`);
      const out = parse(
        await makeDiffStableIdsHandler()({ project_root: resolve(dir, 'head'), baseline_root: resolve(dir, 'base') }),
      );
      expect(out.language).toBe(lang);
      expect(out.scheme).toBe('ids@0.1');
      expect(out.summary.removed + out.summary.changed + out.summary.added + out.summary.moved).toBeGreaterThan(0);
    }
  });

  it('takes the inputs removal_reach takes, less root_kinds', () => {
    expect(Object.keys(diffStableIdsInputShape).sort()).toEqual(['baseline_root', 'language', 'limit', 'project_root']);
  });
});

describe('list_entry_points: the entry-point index', () => {
  const ctx = (): ToolContext => ({ cache: new ProjectCache(2), enablement: floorEnablement() });
  const list = (args: Record<string, unknown>) => makeListEntryPointsHandler(ctx())(args as never) as Promise<Result>;

  it('keeps its inputs as they were', () => {
    expect(Object.keys(listEntryPointsInputShape).sort()).toEqual(['language', 'project_root']);
  });

  it('adds the engine\'s index with its scheme and the digest find_dead_code reports', async () => {
    const out = parse(await list({ project_root: base }));
    for (const k of ['projectRoot', 'cacheHit', 'totalEntryPoints', 'truncated', 'byFramework', 'byLanguage', 'byKind', 'entryPoints']) {
      expect(out, k).toHaveProperty(k);
    }
    expect(out.scheme).toBe('entry-index@0.1');
    expect(out.indexUnavailable).toBeUndefined();
    const dead = parse(await makeFindDeadCodeHandler()({ project_root: base }));
    expect(out.entryIndexDigest).toBe(dead.entryIndexDigest);
    const idx = out.index;
    expect(idx.language).toBe('typescript');
    expect(idx.engine).toEqual(engineIdentity());
    expect(idx.ids).toBe('ids@0.1');
    expect(idx.entries).toEqual([
      expect.objectContaining({ kind: 'export', certainty: 'declared', file: 'src/index.ts', line: 3, guards: [] }),
    ]);
    expect(idx.entries[0].decl).toBe(idx.entries[0].id);
    expect(idx.entries[0].route).toBeUndefined();
    expect(idx.summary).toEqual({ export: 1 });
    expect(idx.byCertainty).toEqual({ declared: 1, conventional: 0, inferred: 0 });
    expect(idx.totalEntries).toBe(1);
    expect(idx.truncated).toBe(false);
    expect(idx.unresolvedRegistrations).toEqual([]);
    expect(idx.partial).toEqual([]);
    expect(idx.partialFiles).toEqual([]);
    expect(Object.keys(out).at(-1)).toBe('provenance');
  });

  it('gives routes as decl, route { method, path }, mounts and guards', async () => {
    const out = parse(await list({ project_root: app }));
    const routes = out.index.entries.filter((e: any) => e.kind === 'route');
    expect(routes.map((r: any) => `${r.route.method} ${r.route.path}`).sort()).toEqual([
      'GET /api/users',
      'GET /health',
      'POST /api/users',
    ]);
    for (const r of routes) {
      expect(r.decl).toBe(r.id);
      expect(r.file).toBe('src/server.js');
      expect(r.guards).toEqual([]);
      expect(r.mounts).toEqual(r.route.path.startsWith('/api') ? ['/api'] : []);
    }
    expect(out.index.summary.route).toBe(3);
  });

  it('gives a scan route that is the same registration the index\'s decl and certainty', async () => {
    const out = parse(await list({ project_root: app }));
    const routes = out.index.entries.filter((e: any) => e.kind === 'route');
    const scan = (method: string, route: string) =>
      out.entryPoints.find((e: any) => e.registrar?.method === method && e.route === route);
    // Inline handlers, and a named handler declared on another line than its registration.
    for (const [method, route, path] of [['get', '/users', '/api/users'], ['post', '/users', '/api/users'], ['get', '/health', '/health']]) {
      const s = scan(method, route);
      const i = routes.find((r: any) => r.route.method === method.toUpperCase() && r.route.path === path);
      expect(s, `${method} ${route}`).toBeTruthy();
      expect(s.decl).toBe(i.decl);
      expect(s.certainty).toBe(i.certainty);
    }
    // Middleware has no index entry, and nothing is added to it.
    const mw = out.entryPoints.find((e: any) => e.kind === 'middleware');
    expect(mw).toBeTruthy();
    expect(mw.decl).toBeUndefined();
  });

  it('leaves every field it had as it was', async () => {
    const out = parse(await list({ project_root: app }));
    for (const e of out.entryPoints) {
      expect(Object.keys(e).filter(k => !['decl', 'certainty'].includes(k)).sort()).toEqual(
        ['file', 'framework', 'handlerLine', 'kind', 'language', 'method', 'registrar', 'route'],
      );
      expect(typeof e.route).toBe('string');
    }
    expect(out.totalEntryPoints).toBe(out.entryPoints.length);
  });

  it('reads Java, Python and Go trees in the same shape', async () => {
    for (const [lang, kind] of [['java', null], ['python', 'main'], ['go', 'main']] as const) {
      const out = parse(await list({ project_root: resolve(fixtures, `graph-facts-${lang}`, 'base') }));
      expect(out.index.language).toBe(lang);
      expect(out.scheme).toBe('entry-index@0.1');
      if (kind) expect(out.index.entries.some((e: any) => e.kind === kind)).toBe(true);
    }
  });

  it('names a file that did not parse', async () => {
    const out = parse(await list({ project_root: broken }));
    expect(out.index.partial).toEqual(['src/bad.ts']);
    expect(out.index.partialFiles[0].file).toBe('src/bad.ts');
  });

  it('says why when no index can be built, and answers the rest as before', async () => {
    const rust = parse(await list({ project_root: app, language: 'rust' }));
    expect(rust.indexUnavailable).toMatch(/not rust/);
    expect(rust.index).toBeUndefined();
    expect(rust.scheme).toBeUndefined();
    expect(rust.entryIndexDigest).toBeUndefined();
    expect(rust.entryPoints).toEqual([]);
    const none = parse(await list({ project_root: app, language: 'java' }));
    expect(none.indexUnavailable).toMatch(/no Java files/);
    const mixed = parse(await list({ project_root: resolve(fixtures, 'mixed') }));
    expect(mixed.indexUnavailable).toMatch(/pass `language`/);
    expect(mixed.entryPoints).toBeDefined();
    const java = parse(await list({ project_root: resolve(fixtures, 'mixed'), language: 'java' }));
    expect(java.index.language).toBe('java');
  });
});

describe('through the server', () => {
  let client: Client;
  const outside = () => join(tmp, 'outside');

  beforeAll(async () => {
    mkdirSync(outside(), { recursive: true });
    const server = buildServer({ allowedRoots: [fixtures, moveBase, moveHead, app] });
    const [c, s] = InMemoryTransport.createLinkedPair();
    await server.connect(s);
    client = new Client({ name: 'graph-diff-entries', version: '0' });
    await client.connect(c);
  });

  afterAll(async () => {
    await client.close();
  });

  it('lists diff_stable_ids, read-only, with input and output schemas', async () => {
    const { tools } = await client.listTools();
    expect(tools.find(x => x.name === 'entry_point_index')).toBeUndefined();
    for (const name of ['diff_stable_ids']) {
      const t = tools.find(x => x.name === name);
      expect(t, name).toBeTruthy();
      expect(t!.inputSchema.type).toBe('object');
      expect(t!.outputSchema?.type).toBe('object');
      expect(t!.annotations?.readOnlyHint).toBe(true);
      expect(t!.description).toBeTruthy();
    }
    const diff = tools.find(x => x.name === 'diff_stable_ids')!;
    expect(diff.inputSchema.required?.sort()).toEqual(['baseline_root', 'project_root']);
  });

  it.each([
    ['diff_stable_ids', () => ({ project_root: moveHead, baseline_root: moveBase })],
    ['list_entry_points', () => ({ project_root: app })],
  ])('%s returns structuredContent that passes its schema and equals its text', async (name, args) => {
    const r = (await client.callTool({ name, arguments: args() })) as Result;
    expect(r.isError, r.content[0]?.text).toBeFalsy();
    expect(r.structuredContent).toEqual(JSON.parse(r.content[0].text));
  });

  it('read-only is true: neither diff_stable_ids nor list_entry_points writes or touches a file in the trees it reads', async () => {
    const before = snapshot(tmp);
    await client.callTool({ name: 'diff_stable_ids', arguments: { project_root: moveHead, baseline_root: moveBase } });
    await client.callTool({ name: 'list_entry_points', arguments: { project_root: app } });
    expect(snapshot(tmp)).toEqual(before);
  });

  it.each([
    ['diff_stable_ids', () => ({ project_root: outside(), baseline_root: moveBase })],
    ['diff_stable_ids', () => ({ project_root: moveHead, baseline_root: outside() })],
  ])('%s refuses a root outside the allowed roots', async (name, args) => {
    const r = (await client.callTool({ name, arguments: args() })) as Result;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/outside the allowed roots/);
  });
});
