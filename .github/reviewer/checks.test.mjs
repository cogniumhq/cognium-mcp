/**
 * The reviewer reads the newest check run of each name, not every one ever attached, and it does
 * not wait on advisory checks. Run with `npm run test:scripts`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { counted, latestPerCheck } from './checks.mjs';

const gha = { slug: 'github-actions' };
/** A head whose `test` was cancelled twice, then re-run green — in the order the API lists them. */
const RERUN = [
  { name: 'test', app: gha, status: 'completed', conclusion: 'cancelled', started_at: '2026-01-02T04:41:10Z', id: 300 },
  { name: 'lint', app: gha, status: 'completed', conclusion: 'cancelled', started_at: '2026-01-02T05:33:42Z', id: 400 },
  { name: 'test', app: gha, status: 'completed', conclusion: 'success', started_at: '2026-01-02T06:04:20Z', id: 200 },
  { name: 'lint', app: gha, status: 'completed', conclusion: 'success', started_at: '2026-01-02T06:04:28Z', id: 500 },
];

const by = (rows) => Object.fromEntries(latestPerCheck(rows).map((r) => [r.name, r.conclusion]));

test('a cancelled run superseded by a green one does not count', () => {
  assert.deepEqual(by(RERUN), { test: 'success', lint: 'success' });
});

test('id order is not time order, so the newest row wins on started_at alone', () => {
  // A re-run keeps the original job id, so the newer success can carry a LOWER id.
  const success = RERUN.find((r) => r.name === 'test' && r.conclusion === 'success');
  const cancelled = RERUN.find((r) => r.name === 'test' && r.conclusion === 'cancelled');
  assert.ok(success.id < cancelled.id, 'the fixture must keep this property, or it does not test the case');
  assert.equal(latestPerCheck(RERUN).find((r) => r.name === 'test').conclusion, 'success');
});

test('a real failure is still a failure — the newest row is what counts, not the best one', () => {
  const rows = [
    { name: 'test', app: gha, status: 'completed', conclusion: 'success', started_at: '2026-01-02T01:00:00Z' },
    { name: 'test', app: gha, status: 'completed', conclusion: 'failure', started_at: '2026-01-02T02:00:00Z' },
  ];
  assert.deepEqual(by(rows), { test: 'failure' });
});

test('a run still going supersedes a finished one, so the head reads pending', () => {
  const rows = [
    { name: 'test', app: gha, status: 'completed', conclusion: 'failure', started_at: '2026-01-02T01:00:00Z' },
    { name: 'test', app: gha, status: 'in_progress', conclusion: null, started_at: '2026-01-02T02:00:00Z' },
  ];
  assert.deepEqual(latestPerCheck(rows).map((r) => r.status), ['in_progress']);
});

test('two apps publishing one name stay two checks, so neither hides the other', () => {
  const rows = [
    { name: 'scan', app: { slug: 'github-actions' }, status: 'completed', conclusion: 'success', started_at: '2026-01-02T01:00:00Z' },
    { name: 'scan', app: { slug: 'some-scanner' }, status: 'completed', conclusion: 'failure', started_at: '2026-01-02T00:00:00Z' },
  ];
  const got = latestPerCheck(rows);
  assert.equal(got.length, 2);
  assert.deepEqual(got.map((r) => r.conclusion).sort(), ['failure', 'success']);
});

test("the reviewer's own check is dropped before any of this", () => {
  const rows = [
    { name: 'review', app: gha, status: 'completed', conclusion: 'failure', started_at: '2026-01-02T01:00:00Z' },
    { name: 'test', app: gha, status: 'completed', conclusion: 'success', started_at: '2026-01-02T01:00:00Z' },
  ];
  assert.deepEqual(by(rows), { review: 'failure', test: 'success' }, 'without the predicate it is kept');
  assert.deepEqual(latestPerCheck(rows, (r) => r.name === 'review').map((r) => r.name), ['test']);
});

test('no rows is no rows — this never invents a passing check', () => {
  assert.deepEqual(latestPerCheck([]), []);
});

test('an advisory check does not hold an approval; every other check does', () => {
  assert.equal(counted('MCP conformance (advisory)'), false);
  assert.equal(counted('lint'), true);
  assert.equal(counted('gate — protocol'), true);
  assert.equal(counted('advisory notes'), true, 'only the `(advisory)` suffix marks a check advisory');
});

test('REQUIRED_CHECKS narrows to exactly the names given, advisory or not', () => {
  assert.equal(counted('lint', ['lint', 'test + coverage']), true);
  assert.equal(counted('build + typecheck', ['lint']), false);
  assert.equal(counted('MCP conformance (advisory)', ['MCP conformance (advisory)']), true);
});
