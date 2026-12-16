/**
 * `diff_stable_ids` and `entry_point_index`.
 *
 * What is pinned here:
 *   - `diff_stable_ids` gives the engine's `ids@0.1` comparison of two trees
 *     (`diffStableIds`, with `detectMoves` pairing moves and renames): body
 *     changes with both sides, additions, removals, settled moves with their
 *     evidence, unchanged declarations counted only; a parse error on either
 *     side is named; refusals as `removal_reach`'s;
 *   - `entry_point_index` gives the engine's `entry-index@0.1` entries
 *     unchanged (routes with method and composed path), counted by kind and
 *     certainty, with the digest `find_dead_code` reports; `kinds` filters
 *     the list but not the counts or the digest;
 *   - through the server: both are listed, the SDK validates the output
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
  makeEntryPointIndexHandler,
  makeFindDeadCodeHandler,
  engineIdentity,
  diffStableIdsInputShape,
  entryPointIndexInputShape,
} from '../src/tools/graph-facts.js';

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
  app = join(tmp, 'app');
  write(app, {
    'package.json': JSON.stringify({ name: 'app', main: 'src/server.js', dependencies: { express: '^4.0.0' } }),
    'src/server.js': [
      "const express = require('express');",
      'const app = express();',
      'const api = express.Router();',
      "api.get('/users', function listUsers(req, res) { res.json([]); });",
      "api.post('/users', function createUser(req, res) { res.json({}); });",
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
    expect(out.summary).toEqual({ unchanged: 4, changed: 1, added: 0, removed: 1, moved: 0, moveCandidates: 0 });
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
  });

  it('cuts every list at limit and says so; the summary counts everything', async () => {
    const out = parse(await makeDiffStableIdsHandler()({ project_root: moveHead, baseline_root: moveBase, limit: 1 }));
    expect(out.truncated).toBe(true);
    for (const k of ['changed', 'added', 'removed', 'moved', 'moveCandidates']) expect(out[k].length).toBeLessThanOrEqual(1);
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

describe('entry_point_index', () => {
  it('lists the engine\'s entries with their digest, the same digest find_dead_code reports', async () => {
    const out = parse(await makeEntryPointIndexHandler()({ project_root: base }));
    expect(out.scheme).toBe('entry-index@0.1');
    expect(out.ids).toBe('ids@0.1');
    expect(out.language).toBe('typescript');
    expect(out.engine).toEqual(engineIdentity());
    expect(out.entries).toEqual([
      expect.objectContaining({ kind: 'export', certainty: 'declared', file: 'src/index.ts', line: 3 }),
    ]);
    expect(out.summary).toEqual({ export: 1 });
    expect(out.byCertainty).toEqual({ declared: 1, conventional: 0, inferred: 0 });
    expect(out.totalEntries).toBe(1);
    expect(out.truncated).toBe(false);
    expect(out.unresolvedRegistrations).toEqual([]);
    expect(out.partial).toEqual([]);
    expect(out.partialFiles).toEqual([]);
    const dead = parse(await makeFindDeadCodeHandler()({ project_root: base }));
    expect(out.entryIndexDigest).toBe(dead.entryIndexDigest);
    expect(Object.keys(out).at(-1)).toBe('provenance');
  });

  it('gives routes with their method and the mounted path', async () => {
    const out = parse(await makeEntryPointIndexHandler()({ project_root: app }));
    const routes = out.entries.filter((e: any) => e.kind === 'route');
    expect(routes.map((r: any) => `${r.method} ${r.path}`).sort()).toEqual(['GET /api/users', 'POST /api/users']);
    for (const r of routes) {
      expect(typeof r.id).toBe('string');
      expect(r.file).toBe('src/server.js');
      expect(typeof r.evidence).toBe('string');
    }
    expect(out.summary.route).toBe(2);
  });

  it('filters by kinds without changing the counts or the digest', async () => {
    const all = parse(await makeEntryPointIndexHandler()({ project_root: app }));
    const routes = parse(await makeEntryPointIndexHandler()({ project_root: app, kinds: ['route'] }));
    expect(routes.entries.every((e: any) => e.kind === 'route')).toBe(true);
    expect(routes.totalEntries).toBe(2);
    expect(routes.summary).toEqual(all.summary);
    expect(routes.entryIndexDigest).toBe(all.entryIndexDigest);
    const cut = parse(await makeEntryPointIndexHandler()({ project_root: app, limit: 1 }));
    expect(cut.entries).toHaveLength(1);
    expect(cut.truncated).toBe(all.totalEntries > 1);
  });

  it('reads Java, Python and Go trees in the same shape', async () => {
    const java = parse(await makeEntryPointIndexHandler()({ project_root: resolve(fixtures, 'graph-facts-java', 'base') }));
    expect(java.language).toBe('java');
    const py = parse(await makeEntryPointIndexHandler()({ project_root: resolve(fixtures, 'graph-facts-python', 'base') }));
    expect(py.language).toBe('python');
    expect(py.entries.some((e: any) => e.kind === 'main')).toBe(true);
    const go = parse(await makeEntryPointIndexHandler()({ project_root: resolve(fixtures, 'graph-facts-go', 'base') }));
    expect(go.language).toBe('go');
    expect(go.entries.some((e: any) => e.kind === 'main')).toBe(true);
  });

  it('names a file that did not parse', async () => {
    const out = parse(await makeEntryPointIndexHandler()({ project_root: broken }));
    expect(out.partial).toEqual(['src/bad.ts']);
    expect(out.partialFiles[0].file).toBe('src/bad.ts');
  });

  it('refuses an empty kinds, a missing root, and the Java-only host option on another language', async () => {
    const empty = (await makeEntryPointIndexHandler()({ project_root: base, kinds: [] })) as Result;
    expect(empty.content[0].text).toMatch(/kinds is empty/);
    const missing = (await makeEntryPointIndexHandler()({ project_root: join(tmp, 'nope') })) as Result;
    expect(missing.content[0].text).toMatch(/does not exist/);
    const notJava = (await makeEntryPointIndexHandler({ exportedPackages: true })({ project_root: base })) as Result;
    expect(notJava.content[0].text).toMatch(/Java trees only/);
  });

  it('takes project_root, language, kinds and limit', () => {
    expect(Object.keys(entryPointIndexInputShape).sort()).toEqual(['kinds', 'language', 'limit', 'project_root']);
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

  it('lists both tools, read-only, with input and output schemas', async () => {
    const { tools } = await client.listTools();
    for (const name of ['diff_stable_ids', 'entry_point_index']) {
      const t = tools.find(x => x.name === name);
      expect(t, name).toBeTruthy();
      expect(t!.inputSchema.type).toBe('object');
      expect(t!.outputSchema?.type).toBe('object');
      expect(t!.annotations?.readOnlyHint).toBe(true);
      expect(t!.description).toBeTruthy();
    }
    const diff = tools.find(x => x.name === 'diff_stable_ids')!;
    expect(diff.inputSchema.required?.sort()).toEqual(['baseline_root', 'project_root']);
    const index = tools.find(x => x.name === 'entry_point_index')!;
    expect(index.inputSchema.required).toEqual(['project_root']);
  });

  it.each([
    ['diff_stable_ids', () => ({ project_root: moveHead, baseline_root: moveBase })],
    ['entry_point_index', () => ({ project_root: app })],
  ])('%s returns structuredContent that passes its schema and equals its text', async (name, args) => {
    const r = (await client.callTool({ name, arguments: args() })) as Result;
    expect(r.isError, r.content[0]?.text).toBeFalsy();
    expect(r.structuredContent).toEqual(JSON.parse(r.content[0].text));
  });

  it('read-only is true: neither tool writes or touches a file in the trees it reads', async () => {
    const before = snapshot(tmp);
    await client.callTool({ name: 'diff_stable_ids', arguments: { project_root: moveHead, baseline_root: moveBase } });
    await client.callTool({ name: 'entry_point_index', arguments: { project_root: app } });
    expect(snapshot(tmp)).toEqual(before);
  });

  it.each([
    ['diff_stable_ids', () => ({ project_root: outside(), baseline_root: moveBase })],
    ['diff_stable_ids', () => ({ project_root: moveHead, baseline_root: outside() })],
    ['entry_point_index', () => ({ project_root: outside() })],
  ])('%s refuses a root outside the allowed roots', async (name, args) => {
    const r = (await client.callTool({ name, arguments: args() })) as Result;
    expect(r.isError).toBe(true);
    expect(r.content[0].text).toMatch(/outside the allowed roots/);
  });
});
