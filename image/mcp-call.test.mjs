/**
 * Tests for image/mcp-call.mjs. A stand-in stdio server (written to a temp
 * file) plays the server, so the suite needs no build and no Docker; the Image
 * workflow runs the real server through the image's `call` target.
 * Run with `npm run test:scripts`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_CALLS, RESULT_SCHEMA, checkTreeLinks, main, parseRequest, prepareTree, resolveInputs, rewritePaths } from './mcp-call.mjs';

function scratch() {
  return mkdtempSync(join(tmpdir(), 'mcp-call-test-'));
}

/** A stand-in server: answers initialize, and echoes each tools/call's arguments; `fail` is a tool error. */
function stubServer(dir) {
  const file = join(dir, 'stub-server.mjs');
  writeFileSync(
    file,
    `import { createInterface } from 'node:readline';
const rl = createInterface({ input: process.stdin });
rl.on('line', (l) => {
  const m = JSON.parse(l);
  if (m.method === 'initialize') {
    console.log(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: '2025-06-18', serverInfo: { name: 'stub', version: '0.0.1' }, capabilities: {} } }));
  } else if (m.method === 'tools/call') {
    const isError = m.params.name === 'fail';
    const roots = process.env.COGNIUM_MCP_ALLOWED_ROOTS;
    console.log(JSON.stringify({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: 'ok' }], structuredContent: { args: m.params.arguments, roots }, isError } }));
  }
});
`,
  );
  return file;
}

function makeTar(dir) {
  const tree = join(dir, 'tree');
  mkdirSync(join(tree, 'src'), { recursive: true });
  writeFileSync(join(tree, 'src', 'a.js'), 'eval(process.argv[2]);\n');
  const tar = join(dir, 'tree.tar');
  const r = spawnSync('tar', ['-cf', tar, '-C', tree, '.']);
  assert.equal(r.status, 0);
  return tar;
}

const req = (calls) => Buffer.from(JSON.stringify({ schema: 'mcp-call/1', calls }));

test('parseRequest takes a valid request and refuses bad ones', () => {
  assert.deepEqual(parseRequest(req([{ tool: 'scan', arguments: { path: '.' } }])), [{ tool: 'scan', arguments: { path: '.' } }]);
  assert.deepEqual(parseRequest(req([{ tool: 'scan' }])), [{ tool: 'scan', arguments: {} }]);
  assert.throws(() => parseRequest(Buffer.from('{')), /request_invalid/);
  assert.throws(() => parseRequest(Buffer.from('{"schema":"x","calls":[{"tool":"a"}]}')), /schema must be/);
  assert.throws(() => parseRequest(req([])), /1 to/);
  assert.throws(() => parseRequest(req(Array.from({ length: MAX_CALLS + 1 }, () => ({ tool: 'a' })))), /1 to/);
  assert.throws(() => parseRequest(req([{ tool: '' }])), /no tool/);
  assert.throws(() => parseRequest(req([{ tool: 'a', arguments: [] }])), /must be an object/);
  assert.throws(() => parseRequest(Buffer.alloc(64 * 1024 + 1, 32)), /request_too_large/);
});

test('rewritePaths resolves under the source root and refuses escapes', () => {
  const extras = new Map([[2, '/x/adv']]);
  assert.deepEqual(rewritePaths({ path: '.', severity: 'high' }, '/s', extras).args, { path: '/s', severity: 'high' });
  assert.deepEqual(rewritePaths({ project_root: 'src/a' }, '/s').args, { project_root: '/s/src/a' });
  assert.deepEqual(rewritePaths({ project_root: '.', advisory_db: '@input/2' }, '/s', extras).args, { project_root: '/s', advisory_db: '/x/adv' });
  assert.match(rewritePaths({ path: '/etc' }, '/s').refused, /path_outside_source/);
  assert.match(rewritePaths({ path: 'a/../../b' }, '/s').refused, /path_outside_source/);
  assert.match(rewritePaths({ path: 3 }, '/s').refused, /must be a string/);
  assert.match(rewritePaths({ advisory_db: '@input/5' }, '/s', extras).refused, /no input 5/);
  assert.match(rewritePaths({ path: '.' }, null).refused, /no source tree/);
});

test('checkTreeLinks refuses a link out of the tree and allows one inside', () => {
  const d = scratch();
  const root = join(d, 'root');
  mkdirSync(join(root, 'in'), { recursive: true });
  symlinkSync(join(root, 'in'), join(root, 'ok'));
  assert.doesNotThrow(() => checkTreeLinks(root));
  symlinkSync(tmpdir(), join(root, 'in', 'out'));
  assert.throws(() => checkTreeLinks(root), /source_link_outside/);
});

test('resolveInputs reads an index of numbered inputs', () => {
  const d = scratch();
  writeFileSync(join(d, 'index.json'), JSON.stringify([
    { index: 0, path: '0', media_type: 'application/json' },
    { index: 1, path: '1' },
    { index: 2, path: '2' },
  ]));
  const r = resolveInputs({ inputsIndex: join(d, 'index.json') });
  assert.equal(r.request, join(d, '0'));
  assert.equal(r.source, join(d, '1'));
  assert.deepEqual([...r.extras], [[2, join(d, '2')]]);
  writeFileSync(join(d, 'empty.json'), '[]');
  assert.throws(() => resolveInputs({ inputsIndex: join(d, 'empty.json') }), /no input 0/);
  assert.throws(() => resolveInputs({}), /request_missing/);
});

test('main runs a batch in one session and writes the result', async () => {
  const d = scratch();
  const server = stubServer(d);
  writeFileSync(join(d, 'req.json'), req([
    { tool: 'scan', arguments: { path: '.' } },
    { tool: 'scan', arguments: { path: '../x' } },
    { tool: 'fail', arguments: { project_root: 'src' } },
  ]));
  const tmp = join(d, 'tmp');
  mkdirSync(tmp);
  const code = await main(['--request', join(d, 'req.json'), '--source', makeTar(d), '--out', join(d, 'out'), '--server', server], { PATH: process.env.PATH, TMPDIR: tmp });
  assert.equal(code, 0);
  const out = JSON.parse(readFileSync(join(d, 'out', 'output.json'), 'utf8'));
  assert.equal(out.schema, RESULT_SCHEMA);
  assert.equal(out.error, null);
  assert.deepEqual(out.server, { name: 'stub', version: '0.0.1' });
  assert.equal(out.results.length, 3);
  const src = join(tmp, 'mcp-call', 'src');
  assert.deepEqual(out.results[0].result.structuredContent, { args: { path: src }, roots: src });
  assert.equal(out.results[1].result.isError, true);
  assert.match(out.results[1].result.content[0].text, /path_outside_source/);
  assert.equal(out.results[2].result.isError, true);
  assert.deepEqual(out.results[2].result.structuredContent.args, { project_root: join(src, 'src') });
  assert.equal(readFileSync(join(src, 'src', 'a.js'), 'utf8'), 'eval(process.argv[2]);\n');
});

test('main reads MCP_CALL_INPUTS and MCP_CALL_OUT, and refuses a scratch in use', async () => {
  const d = scratch();
  const server = stubServer(d);
  const inputs = join(d, 'inputs');
  mkdirSync(inputs);
  writeFileSync(join(inputs, '0'), req([{ tool: 'scan', arguments: { path: '.' } }]));
  writeFileSync(join(inputs, '1'), readFileSync(makeTar(d)));
  writeFileSync(join(inputs, 'index.json'), JSON.stringify([{ index: 0, path: '0' }, { index: 1, path: '1' }]));
  const tmp = join(d, 'tmp');
  mkdirSync(tmp);
  const env = { PATH: process.env.PATH, TMPDIR: tmp, MCP_CALL_INPUTS: join(inputs, 'index.json'), MCP_CALL_OUT: join(d, 'out') };
  assert.equal(await main(['--server', server], env), 0);
  assert.equal(JSON.parse(readFileSync(join(d, 'out', 'output.json'), 'utf8')).results.length, 1);
  assert.equal(await main(['--server', server], env), 1);
  assert.equal(JSON.parse(readFileSync(join(d, 'out', 'output.json'), 'utf8')).error.reason, 'scratch_in_use');
});

test('main reports its own faults in output.json and exits 1', async () => {
  const d = scratch();
  assert.equal(await main(['--request', join(d, 'none.json'), '--out', join(d, 'out')], { PATH: process.env.PATH, TMPDIR: d }), 1);
  assert.equal(JSON.parse(readFileSync(join(d, 'out', 'output.json'), 'utf8')).error.reason, 'request_missing');
  writeFileSync(join(d, 'req.json'), req([{ tool: 'scan' }]));
  writeFileSync(join(d, 'bad.tar'), 'not a tar');
  assert.equal(await main(['--request', join(d, 'req.json'), '--source', join(d, 'bad.tar'), '--out', join(d, 'out2')], { PATH: process.env.PATH, TMPDIR: join(d, 't2') }), 1);
  assert.equal(JSON.parse(readFileSync(join(d, 'out2', 'output.json'), 'utf8')).error.reason, 'source_unreadable');
  assert.equal(await main(['--request'], {}), 1);
});

test('prepareTree checks a directory source for links out, as it does an archive', () => {
  const d = scratch();
  const tree = join(d, 'tree');
  mkdirSync(tree);
  writeFileSync(join(tree, 'a.js'), '1;\n');
  assert.equal(prepareTree(tree, d, 'unused'), tree);
  symlinkSync(tmpdir(), join(tree, 'out'));
  assert.throws(() => prepareTree(tree, d, 'unused'), /source_link_outside/);
});
