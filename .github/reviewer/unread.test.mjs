// Run with `npm run test:scripts`.
//
// The gate these pin stops a reviewer approving while its own footer says "3 file(s) did not fit
// and were not read". The happy-path tests matter as much as the blocking ones — a gate that
// withholds an approval it should have given gets switched off within a week.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unreadHold, unreadReasons, withholdForUnread } from './unread.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));

// ---- what counts as unread ----------------------------------------------------------------------

test('a run that read everything has no unread reasons', () => {
  assert.deepEqual(unreadReasons({ dropped: [], nopatch: [], allFiles: true }), []);
  assert.deepEqual(unreadReasons({}), []);
  assert.deepEqual(unreadReasons(), []);
});

test('dropped files are unread, and the sentence is the one the footer has always printed', () => {
  const r = unreadReasons({ dropped: ['src/a.ts', 'tools/b.ts', 'src/c.mjs'] });
  assert.equal(r.length, 1);
  assert.equal(r[0].kind, 'dropped');
  assert.equal(r[0].text, '3 file(s) did not fit and were not read: src/a.ts, tools/b.ts, src/c.mjs');
  assert.deepEqual(r[0].files, ['src/a.ts', 'tools/b.ts', 'src/c.mjs']);
});

test('a file GitHub returned no patch for is unread', () => {
  const r = unreadReasons({ nopatch: ['src/huge.ts'] });
  assert.equal(r.length, 1);
  assert.equal(r[0].kind, 'nopatch');
  assert.match(r[0].text, /no patch for 1 file\(s\).*src\/huge\.ts/);
});

test('a truncated file list is unread even with nothing dropped', () => {
  const r = unreadReasons({ dropped: [], nopatch: [], allFiles: false });
  assert.equal(r.length, 1);
  assert.equal(r[0].kind, 'file-list');
  assert.match(r[0].text, /file list was truncated/);
});

test('every reason is reported, not just the first', () => {
  const r = unreadReasons({ dropped: ['a.ts'], nopatch: ['b.ts'], allFiles: false });
  assert.deepEqual(r.map((x) => x.kind), ['dropped', 'nopatch', 'file-list']);
});

test('the reasons do not alias the caller’s arrays', () => {
  const dropped = ['a.ts'];
  const r = unreadReasons({ dropped });
  r[0].files.push('b.ts');
  assert.deepEqual(dropped, ['a.ts']);
});

// ---- what it does to the verdict ------------------------------------------------------------------

test('APPROVE is withheld when anything was unread', () => {
  const r = unreadReasons({ dropped: ['a.ts', 'b.ts', 'c.ts'] });
  assert.equal(withholdForUnread('APPROVE', r), true);
});

test('APPROVE is posted normally when the whole diff was read — the happy path is not broken', () => {
  assert.equal(withholdForUnread('APPROVE', unreadReasons({ dropped: [], nopatch: [], allFiles: true })), false);
  assert.equal(withholdForUnread('APPROVE', []), false);
});

test('only an APPROVE is withheld; the blocking verdicts are posted whatever was read', () => {
  const r = unreadReasons({ dropped: ['a.ts'] });
  assert.equal(withholdForUnread('REQUEST_CHANGES', r), false);
  assert.equal(withholdForUnread('OWNER_DECISION', r), false);
});

// ---- the notice ------------------------------------------------------------------------------------

test('the notice names every unread file and says no approval was recorded', () => {
  const body = unreadHold(unreadReasons({ dropped: ['src/a.ts', 'tools/b.ts'], allFiles: false }));
  assert.match(body, /^## Approval withheld: the reviewer did not read the whole diff/);
  assert.match(body, /src\/a\.ts/);
  assert.match(body, /tools\/b\.ts/);
  assert.match(body, /file list was truncated/);
  assert.match(body, /`reviewDecision` stays empty/);
  assert.match(body, /A person must read the files named above/);
  // It is prepended to the model's review, so it must end in a rule, not run into it.
  assert.match(body, /\n---\n\n$/);
});

// ---- review.mjs must actually honour it --------------------------------------------------------------
// The functions above are pure and provable; the wiring is not, and `review.mjs` is a top-level-await
// script that cannot be imported without a GitHub token and a model endpoint. These pin the three
// call sites by source, as `workflow.test.mjs` does for reviewer.yml, and for the same reason: a
// later edit could drop one of them with every other test still green.

const REVIEW = readFileSync(join(HERE, 'review.mjs'), 'utf8');

test('review.mjs computes the unread reasons and gates the approval on them', () => {
  assert.match(REVIEW, /import \{[^}]*withholdForUnread[^}]*\} from '\.\/unread\.mjs'/);
  assert.match(REVIEW, /unreadReasons\(\{\s*dropped,\s*nopatch,\s*allFiles\s*\}\)/);
  assert.match(REVIEW, /const unreadNotice = withholdForUnread\(event, unread\) \? unreadHold\(unread\) : null;/);
});

test('a withheld approval is posted as a COMMENT, never as an APPROVE', () => {
  assert.match(REVIEW, /if \(unreadNotice\) await post\('COMMENT', unreadNotice \+ out\);/);
});

test('a withheld approval leaves the check red', () => {
  const at = REVIEW.indexOf('if (unreadNotice) {');
  assert.ok(at > 0, 'review.mjs ends with an unreadNotice exit');
  assert.match(REVIEW.slice(at), /process\.exit\(1\)/);
});

test('the footer sentence comes from unread.mjs, so it cannot disagree with the gate', () => {
  assert.match(REVIEW, /\.\.\.unread\.map\(\(r\) => `_\*\*\$\{r\.text\}\.\*\*_`\)/);
  // Prose may quote the sentence; a second TEMPLATE that rebuilds it may not — that is how the
  // footer and the verdict would come to be computed from different values.
  assert.doesNotMatch(
    REVIEW,
    /did not fit and were not read: \$\{/,
    'the sentence must be built in unread.mjs only, so the footer and the gate read one value',
  );
});
