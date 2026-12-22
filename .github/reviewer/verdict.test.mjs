// The verdict marker: one marker, the newest bot review, the exact head — else hold. Run with `npm run test:scripts`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { approvalMarker, approvalRefusal, approvedFooter, readMarkers, nextStep, readVerdict, refusedFooter, reviewBody } from './verdict.mjs';

const HEAD = 'abc123def456789012345678901234567890abcd';
const comment = (body) => ({ event: 'COMMENT', body });

test('a marker for this head clears; anything else holds', () => {
  assert.deepEqual(readVerdict([comment(`looks good\n${approvalMarker(HEAD)}`)], HEAD).clear, true);
  assert.equal(readVerdict([], HEAD).clear, false);
  assert.equal(readVerdict([{ event: 'CHANGES_REQUESTED', body: 'x' }], HEAD).clear, false);
  assert.equal(readVerdict([comment('no marker here')], HEAD).clear, false);
  assert.equal(readVerdict([comment(approvalMarker('other'.padEnd(40, '0')))], HEAD).clear, false, 'a re-push invalidates the marker');
  assert.equal(readVerdict([comment(`${approvalMarker(HEAD)}\n${approvalMarker(HEAD)}`)], HEAD).clear, false, 'two markers hold: ambiguous');
  assert.equal(readVerdict([comment('<!-- cognium-review-verdict: {oops} -->')], HEAD).clear, false, 'an unparseable marker holds');
});

test('the newest bot review decides: a later withhold supersedes an earlier approval', () => {
  const approval = comment(`fine\n${approvalMarker(HEAD)}`);
  const withheld = comment('## Approval withheld: the checks on this commit are not green');
  assert.equal(readVerdict([withheld, approval], HEAD).clear, false);
  assert.equal(readVerdict([approval, withheld], HEAD).clear, true);
});

test('readMarkers keeps unparseable markers as null, never skips them', () => {
  assert.deepEqual(readMarkers(`a ${approvalMarker(HEAD)} b <!-- cognium-review-verdict: {oops} -->`), [{ event: 'APPROVE', sha: HEAD }, null]);
});

test('refusedFooter: the human sentence plus exactly one marker the gate clears on', () => {
  const body = refusedFooter('Nothing wrong is visible.', HEAD);
  assert.match(body, /could not be recorded as one/);
  assert.deepEqual(readVerdict([{ event: 'COMMENT', body }], HEAD), { clear: true, reason: 'approval marker for this head' });
});

// ---- the accepted APPROVE carries the marker too ----------------------------------------------------

test('approvedFooter: a native APPROVE GitHub accepted clears the gate for its head, and only its head', () => {
  const body = approvedFooter('Nothing wrong is visible.', HEAD);
  assert.equal(readMarkers(body).length, 1, 'exactly one marker');
  assert.deepEqual(readVerdict([{ event: 'APPROVE', body }], HEAD), { clear: true, reason: 'approval marker for this head' });
  assert.equal(readVerdict([{ event: 'APPROVE', body }], 'f'.repeat(40)).clear, false, 'a re-push invalidates it');
  assert.equal(readVerdict([{ event: 'APPROVE', body: 'Nothing wrong is visible.' }], HEAD).clear, false,
    'a native APPROVE with no marker holds — which is why the accepted path must write one');
});

const REVIEW = readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'review.mjs'), 'utf8');

test('review.mjs posts the APPROVE with the marker, and the refused path footers the un-footered text', () => {
  assert.match(REVIEW, /post\('APPROVE', keyed \+ approvedFooter\(out, HEAD\), true\)/,
    'the accepted APPROVE must carry the marker, or enabling can_approve_pull_request_reviews holds every PR');
  // The catch must footer `out` (no marker yet), never the approvedFooter body: two markers hold.
  const at = REVIEW.indexOf("if (refusal === 'policy') {");
  assert.notEqual(at, -1, 'the refused-approval branch is gone');
  const block = REVIEW.slice(at, REVIEW.indexOf('}', at));
  assert.match(block, /out = keyed \+ refusedFooter\(out, HEAD\);/);
  assert.ok(!/out = approvedFooter/.test(REVIEW), '`out` itself must never carry a marker before the catch');
  assert.match(REVIEW, /'approval-rejected',\s*\n?\s*\);/, 'an unrecognised 422 ends with a named cause');
});

test('approvalRefusal: recognised by 422 and a phrase, not one exact sentence', () => {
  const e = (status, text) => `GitHub POST /repos/o/r/pulls/1/reviews -> ${status}: ${text}`;
  assert.equal(approvalRefusal(e(422, '{"message":"Unprocessable Entity","errors":["GitHub Actions is not permitted to approve pull requests."]}')), 'policy', 'today\'s sentence');
  assert.equal(approvalRefusal(e(422, 'GitHub Actions is not allowed to approve pull requests')), 'policy', 'reworded');
  assert.equal(approvalRefusal(e(422, 'Reviews from this integration cannot approve a pull request')), 'policy', 'reworded');
  assert.equal(approvalRefusal(e(422, 'Approving pull requests is forbidden for GitHub Actions')), 'unrecognised',
    'the phrase must come before "approv": anything looser starts matching validation errors');
  assert.equal(approvalRefusal(e(422, 'Validation Failed: commit_id is not part of the pull request')), 'unrecognised', 'another 422 fails closed');
  assert.equal(approvalRefusal(e(403, 'not permitted to approve')), null, 'not a 422: not this refusal');
  assert.equal(approvalRefusal(new Error('fetch failed')), null);
});

test('a review is bullets with bold labels, and its rule does not turn it into a heading', () => {
  const body = reviewBody('Owner decides: `a.yml` is reserved.\n**Checked:** `b.test.mjs` runs it.\n- **Open**: Does c?', ['_one_', '_two_']);
  assert.equal(body, '- **Owner decides:** `a.yml` is reserved.\n- **Checked:** `b.test.mjs` runs it.\n- **Open:** Does c?\n\n---\n\n_one_\n\n_two_\n');
  assert.doesNotMatch(body, /[^\n]\n---/, 'text directly above --- is a heading in Markdown');
  // a re-used review is shaped again
  assert.equal(reviewBody(body.split(/\n---\n/)[0], ['_one_', '_two_']), body);
  // only a label at the start of a line is one
  assert.match(reviewBody('The word Checked: here.', []), /^The word Checked: here\.\n/);
});

test('every line of dashes the reviewer writes has a blank line above it', async () => {
  const { readFileSync } = await import('node:fs');
  for (const f of ['review.mjs', 'unread.mjs']) {
    const lines = readFileSync(new URL(`./${f}`, import.meta.url), 'utf8').split('\n').map((l) => l.trim());
    lines.forEach((l, i) => { if (l === "'---',") assert.equal(lines[i - 1], "'',", `${f}:${i + 1}`); });
  }
});

test('every verdict says who does what next', () => {
  assert.match(nextStep('REQUEST_CHANGES'), /the author:\*\* do what each \*\*Must fix/);
  assert.match(nextStep('OWNER_DECISION'), /a maintainer:\*\* to accept, comment .* and merge once/);
  assert.match(nextStep('APPROVE'), /nothing to fix/);
  assert.equal(nextStep('OTHER'), '');
});
