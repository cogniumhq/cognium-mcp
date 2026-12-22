/**
 * A transient GitHub read must not become a verdict. Run with `npm run test:scripts`.
 * Every case drives `ghRequest` with a
 * stubbed fetch and a stubbed sleep — nothing dials, nothing waits, and the backoff is asserted as
 * the sequence of sleeps asked for, never as elapsed wall-clock.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ApiUnreachable, ghAttempts, ghBackoffMs, ghRequest } from './ghapi.mjs';

const ok = (status = 200) => ({ ok: status >= 200 && status < 300, status });
const refused = () => Object.assign(new TypeError('fetch failed'), { cause: new Error('connect ECONNREFUSED 192.0.2.1:443') });

/** A fetch that plays the given script: an Error is thrown, anything else is returned. */
const scripted = (steps) => {
  const calls = [];
  const fetch = async (url, init) => {
    calls.push({ url, method: init?.method ?? 'GET' });
    const next = steps[Math.min(calls.length - 1, steps.length - 1)];
    if (next instanceof Error) throw next;
    return next;
  };
  return { fetch, calls };
};

const harness = (steps, opts = {}) => {
  const { fetch, calls } = scripted(steps);
  const slept = [];
  const warned = [];
  return {
    calls,
    slept,
    warned,
    run: () => ghRequest({
      url: 'https://api.github.com/repos/o/r/commits/abc/check-runs',
      fetch,
      sleep: async (ms) => { slept.push(ms); },
      warn: (m) => warned.push(m),
      attempts: 4,
      backoffMs: 10,
      ...opts,
    }),
  };
};

test('the happy path makes one call and sleeps not at all', async () => {
  const h = harness([ok()], { retry: true });
  assert.equal((await h.run()).status, 200);
  assert.equal(h.calls.length, 1);
  assert.deepEqual(h.slept, []);
});

test('a transient `fetch failed` is retried and the read succeeds', async () => {
  const h = harness([refused(), refused(), ok()], { retry: true });
  assert.equal((await h.run()).status, 200);
  assert.equal(h.calls.length, 3);
  assert.deepEqual(h.slept, [10, 20], 'backoff grows with the attempt');
  assert.equal(h.warned.length, 2, 'each retry is visible in the log');
});

test('a read that stays unreachable ends in ApiUnreachable, not a raw TypeError', async () => {
  const h = harness([refused()], { retry: true });
  const e = await h.run().then(() => null, (x) => x);
  assert.ok(e instanceof ApiUnreachable, `got ${e?.name}: ${e?.message}`);
  assert.equal(e.attempts, 4, 'it used the whole budget before giving up');
  assert.equal(h.calls.length, 4);
  assert.deepEqual(h.slept, [10, 20, 30]);
  assert.match(e.message, /GET https:\/\/api\.github\.com/, 'the message names the read that failed');
  assert.match(e.message, /fetch failed/);
});

test('a 502 and a 429 are retried; the answer that follows is returned', async () => {
  for (const status of [429, 500, 502, 503]) {
    const h = harness([ok(status), ok(200)], { retry: true });
    assert.equal((await h.run()).status, 200, `status=${status}`);
    assert.equal(h.calls.length, 2, `status=${status}`);
  }
});

test('a sustained 5xx is unreachable too: no answer we may judge a head on', async () => {
  const h = harness([ok(502)], { retry: true });
  const e = await h.run().then(() => null, (x) => x);
  assert.ok(e instanceof ApiUnreachable);
  assert.match(e.message, /HTTP 502/);
});

test('a status the caller must judge (404, 422) is returned untouched and never retried', async () => {
  for (const status of [404, 422, 403]) {
    const h = harness([ok(status)], { retry: true });
    const r = await h.run();
    assert.equal(r.status, status);
    assert.equal(h.calls.length, 1, `retried a ${status}`);
  }
});

test('a non-transient throw is a defect and surfaces as itself, not as an outage', async () => {
  const bug = new TypeError("Cannot read properties of undefined (reading 'slug')");
  const h = harness([bug], { retry: true });
  const e = await h.run().then(() => null, (x) => x);
  assert.equal(e, bug, 'wrapping a bug in ApiUnreachable would hide it behind a retry');
  assert.equal(h.calls.length, 1);
});

test('a POST is never repeated: a lost answer must not become a second review', async () => {
  const h = harness([refused()], { retry: false, init: { method: 'POST' } });
  const e = await h.run().then(() => null, (x) => x);
  assert.ok(e instanceof ApiUnreachable);
  assert.equal(h.calls.length, 1, 'a repeated POST to /reviews would post the review twice');
  assert.deepEqual(h.slept, []);
  assert.equal(e.attempts, 1);
  assert.match(e.message, /^POST /);
});

test('attempts: 1 means one try and no sleep, so a caller can turn the retry off', async () => {
  const h = harness([refused()], { retry: true, attempts: 1 });
  await assert.rejects(h.run(), ApiUnreachable);
  assert.equal(h.calls.length, 1);
  assert.deepEqual(h.slept, []);
});

test('GH_FETCH_ATTEMPTS parses to a positive integer, else 4', () => {
  assert.equal(ghAttempts('2'), 2);
  assert.equal(ghAttempts('1'), 1);
  for (const raw of [undefined, '', 'nonsense', '0', '-1', '2.5', 'NaN']) {
    assert.equal(ghAttempts(raw), 4, `${raw} must not silently disable the retry`);
  }
});

test('GH_FETCH_BACKOFF_MS parses to a positive number, else 2000', () => {
  assert.equal(ghBackoffMs('50'), 50);
  assert.equal(ghBackoffMs('0.5'), 0.5);
  for (const raw of [undefined, '', 'nonsense', '0', '-5']) assert.equal(ghBackoffMs(raw), 2000, `${raw}`);
});
