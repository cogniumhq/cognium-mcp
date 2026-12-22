/**
 * Run with `npm run test:scripts`.
 *
 * A crashed reviewer, an unconfigured one and one that deliberately withheld approval would all be
 * "review — failure" on the pull request. The cause id in the summary is what tells them apart,
 * so these pin the catalogue AND pin that `review.mjs` still names itself at every ending: an
 * ending that stops printing one is how this regresses, and it would regress silently.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { OUTCOMES, outcomeBlock } from './outcome.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REVIEW = readFileSync(join(HERE, 'review.mjs'), 'utf8');

test('the block is a heading carrying the cause id, then the sentence', () => {
  const b = outcomeBlock('checks-unreadable');
  assert.match(b, /\n### reviewer outcome: checks-unreadable\n/);
  assert.ok(b.includes(OUTCOMES['checks-unreadable']));
});

test('detail is appended when there is any, and no empty paragraph when there is not', () => {
  assert.match(outcomeBlock('crashed', 'ECONNREFUSED'), /\nECONNREFUSED\n$/);
  assert.equal(outcomeBlock('approved').split('\n').filter((l) => l === '').length, 3);
});

test('an id with no catalogue entry says so rather than printing a blank heading', () => {
  const b = outcomeBlock('invented-here');
  assert.match(b, /### reviewer outcome: invented-here/);
  assert.match(b, /no catalogue entry/);
});

test('every sentence is a sentence: it says what happened and whose problem it is', () => {
  for (const [id, sentence] of Object.entries(OUTCOMES)) {
    assert.match(sentence, /^[A-Z`]/, `${id} does not start a sentence`);
    assert.match(sentence, /\.$/, `${id} does not end one`);
    assert.ok(sentence.length > 40, `${id} is too short to answer "is this me or the runner?"`);
  }
});

test('the three commonest red causes are each their own id, and say which is whose', () => {
  // (1) the network, (2) the configuration gap, (3) the diff that did not fit. All three are a red
  // `review` and nothing else; the point of the ids is that they do not read alike.
  const ids = ['checks-unreadable', 'not-configured', 'diff-unread'];
  assert.equal(new Set(ids.map((i) => OUTCOMES[i])).size, 3, 'two causes share a sentence');
  assert.match(OUTCOMES['checks-unreadable'], /not your change/);
  assert.match(OUTCOMES['not-configured'], /not configured/);
  assert.match(OUTCOMES['diff-unread'], /person must read/);
});

/** Every `conclude('x')` and `fail(…, 'x')` literal in review.mjs. */
const namedInReview = () => {
  const ids = new Set();
  for (const m of REVIEW.matchAll(/\bconclude\(\s*'([a-z-]+)'/g)) ids.add(m[1]);
  for (const m of REVIEW.matchAll(/\bfail\([\s\S]*?,\s*'([a-z-]+)',?\s*\)/g)) ids.add(m[1]);
  return ids;
};

test('review.mjs names only ids this catalogue defines', () => {
  const used = namedInReview();
  assert.ok(used.size >= 6, `found ${used.size} cause ids in review.mjs; the scan is broken`);
  for (const id of used) assert.ok(id in OUTCOMES, `review.mjs names \`${id}\`, which the catalogue does not define`);
});

test('every ending of review.mjs names a cause before it exits', () => {
  // `fail()` always names one (its default is `crashed`), so the endings that could go unnamed are
  // the ones that print their own ::error:: and exit: the four verdicts, plus the unreadable-head
  // refusal. Each must be preceded by a conclude() inside the same block.
  for (const [open, id] of [
    ["if (event === 'REQUEST_CHANGES') {", 'changes-requested'],
    ["if (event === 'OWNER_DECISION') {", 'owner-decision'],
    ['if (unreadNotice) {\n', 'diff-unread'],
    ['if (heldNotice) {\n', 'checks-not-green'],
  ]) {
    const at = REVIEW.indexOf(open);
    assert.notEqual(at, -1, `review.mjs no longer has the ${id} ending as written; update this pin deliberately`);
    const block = REVIEW.slice(at, REVIEW.indexOf('}', at));
    assert.ok(block.includes(`conclude('${id}')`), `the ${id} ending exits without naming itself`);
    assert.ok(block.includes('process.exit(1)'), `the ${id} ending no longer exits red`);
  }
  assert.match(REVIEW, /fail\(\s*\n?[\s\S]{0,400}?'checks-unreadable',\s*\n?\s*\);/, 'the unreadable-head refusal no longer names itself');
  assert.match(REVIEW, /conclude\('approved',/, 'the green ending no longer names itself');
});

test('the unreadable-head refusal posts nothing: a failed read is not a verdict', () => {
  const at = REVIEW.indexOf('if (checksUnreadable && !unreadNotice) {');
  assert.notEqual(at, -1, 'the unreadable-head refusal is gone');
  const block = REVIEW.slice(at, REVIEW.indexOf('\n}', at));
  assert.ok(!/\bpost\(/.test(block), 'posting a review here would read as a verdict');
  assert.ok(!/clearStaleBotBlocks/.test(block));
});

test('a pull request the reviewer may not review ends green, names itself, and posts nothing', () => {
  const at = REVIEW.indexOf('if (!who.review) {');
  assert.notEqual(at, -1, 'review.mjs no longer re-checks eligibility');
  const block = REVIEW.slice(at, REVIEW.indexOf('\n}', at));
  assert.ok(block.includes("conclude('not-eligible', who.note)"));
  assert.ok(block.includes('process.exit(0)'));
  assert.ok(!/\bpost\(|\bapi\(/.test(block), 'a skipped pull request gets no bot verdict');
  // and the check runs before the diff is read or the model is asked
  assert.ok(at < REVIEW.indexOf('/pulls/${PR}/files'), 'eligibility is decided before the diff is read');
  assert.ok(at < REVIEW.indexOf('await askModel()'), 'eligibility is decided before the model is asked');
});
