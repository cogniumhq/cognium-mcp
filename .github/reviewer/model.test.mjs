/**
 * The model call's retry policy and answer reader. Run with `npm run test:scripts`.
 * It imports the module `review.mjs` ships, so dropping the retry loop or loosening a pattern fails here.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { callModel, readAnswer, modelAttempts, modelBackoffMs, transientFetchError, transientHttpStatus } from './model.mjs';

class Exit extends Error {}

/** `fetch` answers from `script` in order: a number is an HTTP status, an Error is thrown. */
const harness = (script, overrides = {}) => {
  const seen = { calls: 0, sleeps: [], outage: [], failed: [] };
  const deps = {
    endpoint: 'https://model.test/v1/chat/completions',
    key: 'k',
    payload: { model: 'm', messages: [] },
    timeoutMs: 1000,
    attempts: 4,
    backoffMs: 1,
    fetch: async () => {
      const next = script[Math.min(seen.calls++, script.length - 1)];
      if (next instanceof Error) throw next;
      return { ok: next >= 200 && next < 300, status: next, text: async () => `status ${next}` };
    },
    sleep: async (ms) => { seen.sleeps.push(ms); },
    warn: () => {},
    onUnreachable: async (detail) => { seen.outage.push(detail); throw new Exit('unreachable'); },
    fail: (m) => { seen.failed.push(m); throw new Exit('fail'); },
    ...overrides,
  };
  return { seen, run: () => callModel(deps) };
};

const blip = () => new TypeError('fetch failed');

test('one blip then 200: two calls, no outage notice', async () => {
  const { seen, run } = harness([blip(), 200]);
  const res = await run();
  assert.equal(res.status, 200);
  assert.equal(seen.calls, 2);
  assert.deepEqual(seen.outage, []);
  assert.deepEqual(seen.failed, []);
  assert.deepEqual(seen.sleeps, [1]);
});

test('four blips: four calls, one outage notice', async () => {
  const { seen, run } = harness([blip(), blip(), blip(), blip()]);
  await assert.rejects(run(), Exit);
  assert.equal(seen.calls, 4);
  assert.equal(seen.outage.length, 1);
  assert.match(seen.outage[0], /fetch failed/);
  assert.deepEqual(seen.sleeps, [1, 2, 3]);
});

test('401: one call, no outage notice, fails', async () => {
  const { seen, run } = harness([401]);
  await assert.rejects(run(), Exit);
  assert.equal(seen.calls, 1);
  assert.deepEqual(seen.outage, []);
  assert.equal(seen.failed.length, 1);
  assert.match(seen.failed[0], /401/);
});

test('four 503s: four calls, one outage notice', async () => {
  const { seen, run } = harness([503, 503, 503, 503]);
  await assert.rejects(run(), Exit);
  assert.equal(seen.calls, 4);
  assert.equal(seen.outage.length, 1);
  assert.match(seen.outage[0], /503/);
});

test('429 then 200 is retried', async () => {
  const { seen, run } = harness([429, 200]);
  assert.equal((await run()).status, 200);
  assert.equal(seen.calls, 2);
});

test('a non-transient throw: one call, no outage notice, fails', async () => {
  const { seen, run } = harness([new Error('invalid json in response')]);
  await assert.rejects(run(), Exit);
  assert.equal(seen.calls, 1);
  assert.deepEqual(seen.outage, []);
  assert.equal(seen.failed.length, 1);
});

test('the model timeout is not retried: one call, one outage notice', async () => {
  // What AbortSignal.timeout throws. Four of these would outlast the job.
  const timeout = new DOMException('The operation was aborted due to timeout', 'TimeoutError');
  const { seen, run } = harness([timeout, 200]);
  await assert.rejects(run(), Exit);
  assert.equal(seen.calls, 1);
  assert.equal(seen.outage.length, 1);
});

test('fetch gets the endpoint, bearer key, JSON payload and an abort signal', async () => {
  let got;
  const { run } = harness([200], {
    fetch: async (url, init) => { got = { url, init }; return { ok: true, status: 200 }; },
  });
  await run();
  assert.equal(got.url, 'https://model.test/v1/chat/completions');
  assert.equal(got.init.method, 'POST');
  assert.equal(got.init.headers.Authorization, 'Bearer k');
  assert.deepEqual(JSON.parse(got.init.body), { model: 'm', messages: [] });
  assert.ok(got.init.signal instanceof AbortSignal);
});

test('transientFetchError matches network blips only', () => {
  assert.equal(transientFetchError(new TypeError('fetch failed')), true);
  assert.equal(transientFetchError(new Error('getaddrinfo ENOTFOUND api.example.test')), true);
  assert.equal(transientFetchError(new Error('read ECONNRESET')), true);
  assert.equal(transientFetchError(new Error('getaddrinfo EAI_AGAIN api.example.test')), true);
  assert.equal(transientFetchError(new Error('invalid json in response')), false);
});

test('transientHttpStatus covers 429 and 5xx only', () => {
  assert.equal(transientHttpStatus(429), true);
  assert.equal(transientHttpStatus(500), true);
  assert.equal(transientHttpStatus(503), true);
  assert.equal(transientHttpStatus(401), false);
  assert.equal(transientHttpStatus(400), false);
  assert.equal(transientHttpStatus(undefined), false);
});

test('modelAttempts falls back to 4 on anything but a positive integer', () => {
  assert.equal(modelAttempts(undefined), 4);
  assert.equal(modelAttempts(''), 4);
  assert.equal(modelAttempts('abc'), 4);
  assert.equal(modelAttempts('0'), 4);
  assert.equal(modelAttempts('2.5'), 4);
  assert.equal(modelAttempts('1'), 1);
  assert.equal(modelAttempts('6'), 6);
});

test('modelBackoffMs falls back to 4000 on anything but a positive number', () => {
  assert.equal(modelBackoffMs(undefined), 4000);
  assert.equal(modelBackoffMs('abc'), 4000);
  assert.equal(modelBackoffMs('-5'), 4000);
  assert.equal(modelBackoffMs('250'), 250);
});

const stream = (...parts) => new Response(new ReadableStream({
  start(c) { for (const p of parts) c.enqueue(p); c.close(); },
}), { headers: { 'content-type': 'text/event-stream; charset=utf-8' } });
const bytes = (s) => new TextEncoder().encode(s);
const ev = (delta, finish_reason = null, more = {}) => `data: ${JSON.stringify({ choices: [{ delta, finish_reason }], ...more })}\n\n`;

test('a stream is read whole, without the reasoning, wherever the bytes are cut', async () => {
  const all = bytes(ev({ reasoning_content: 'VERDICT: no' }) + ev({ content: 'VERDICT: APPROVE\n' }) + ev({ content: 'Fïne.' })
    + ev({}, 'stop', { usage: { prompt_tokens: 7, completion_tokens: 2 } }) + 'data: [DONE]\n\n');
  for (const n of [1, 5, 40, all.length]) {
    const parts = [];
    for (let i = 0; i < all.length; i += n) parts.push(all.slice(i, i + n));
    assert.deepEqual(await readAnswer(stream(...parts)), { text: 'VERDICT: APPROVE\nFïne.', usage: { prompt_tokens: 7, completion_tokens: 2 } });
  }
});

test('a stream that stops early, hits a length limit or carries an error is not an answer', async () => {
  const said = bytes(ev({ content: 'VERDICT: APPROVE' }));
  await assert.rejects(readAnswer(stream(said)), /not complete/);
  await assert.rejects(readAnswer(stream(said, bytes(ev({}, 'length')))), /length/);
  await assert.rejects(readAnswer(stream(said, bytes('data: {"error":{"message":"busy"}}\n\n'))), /busy/);
});

test('a plain JSON reply is still read', async () => {
  assert.equal((await readAnswer(Response.json({ choices: [{ message: { content: 'x' } }] }))).text, 'x');
});
