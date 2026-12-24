/**
 * Tests for scripts/image-smoke.mjs: the answer checks, and one real run
 * against a stand-in server written inline (so the suite needs no build and
 * no Docker). Run with `npm run test:scripts`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkAnswers, runSmoke, REQUIRED_TOOLS, SERVER_NAME } from './image-smoke.mjs';

const tools = REQUIRED_TOOLS.map((name) => ({ name }));
const init = { jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-06-18', serverInfo: { name: SERVER_NAME, version: '9.9.9' } } };
const list = { jsonrpc: '2.0', id: 2, result: { tools } };

test('answers from the server pass', () => {
  assert.deepEqual(checkAnswers(init, list), []);
});

test('another server name is refused', () => {
  const other = { ...init, result: { ...init.result, serverInfo: { name: 'x', version: '1' } } };
  assert.match(checkAnswers(other, list)[0], /serverInfo.name is x/);
});

test('a missing core tool is refused', () => {
  const short = { ...list, result: { tools: tools.slice(1) } };
  assert.deepEqual(checkAnswers(init, short), [`tools/list lacks ${REQUIRED_TOOLS[0]}`]);
});

test('an error answer is refused', () => {
  const problems = checkAnswers({ jsonrpc: '2.0', id: 1, error: { code: -1, message: 'no' } }, { jsonrpc: '2.0', id: 2, error: { code: -1 } });
  assert.equal(problems.length, 2);
});

test('runs a stdio server end to end', async () => {
  // A stand-in that answers initialize and tools/list as the server would.
  const stub = `
    const rl = require('node:readline').createInterface({ input: process.stdin });
    rl.on('line', (l) => {
      const m = JSON.parse(l);
      if (m.id === 1) console.log(JSON.stringify(${JSON.stringify(init)}));
      if (m.id === 2) console.log(JSON.stringify(${JSON.stringify(list)}));
    });`;
  const { init: i, list: l } = await runSmoke([process.execPath, '-e', stub], { timeoutMs: 10_000 });
  assert.deepEqual(checkAnswers(i, l), []);
});

test('a server that exits before answering fails the smoke', async () => {
  await assert.rejects(runSmoke([process.execPath, '-e', 'process.exit(3)'], { timeoutMs: 10_000 }), /exited \(3\)/);
});
