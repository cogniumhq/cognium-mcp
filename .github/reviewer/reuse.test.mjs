// One paid review per change. Run with `npm run test:scripts`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inputKey, inputMarker, noMarkers, reusable, stableDiff } from './reuse.mjs';

const base = { model: 'm', rules: 'r', repo: 'map', title: 't', body: 'b', diff: 'index aaa1111..bbb2222 100644\n@@ -1,2 +1,3 @@ fn\n a\n+b\n' };
const key = inputKey(base);
const bot = (body, over = {}) => ({ user: { login: 'github-actions[bot]' }, state: 'COMMENTED', commit_id: 'c'.repeat(40), body, ...over });
const reviewed = (event = 'APPROVE', k = key) => bot(`${inputMarker(event, k)}**Checked:** fine.\n\n---\n_footer_`);

test('taking main in moves blob ids and line numbers, and the key stays', () => {
  assert.equal(inputKey({ ...base, diff: base.diff.replace('aaa1111..bbb2222', 'ccc3333..ddd4444').replace('-1,2 +1,3', '-41,2 +57,3') }), key);
});

test('anything else the model is shown changes the key', () => {
  for (const over of [{ model: 'x' }, { rules: 'x' }, { repo: 'x' }, { title: 'x' }, { body: 'x' }, { diff: base.diff.replace('+b', '+c') }, { diff: base.diff.replace(' a', ' z') }, { title: 'tb', body: '' }]) {
    assert.notEqual(inputKey({ ...base, ...over }), key, JSON.stringify(over));
  }
  assert.ok(stableDiff('+index abc..def').includes('abc'), 'an added line is content, not a header');
});

test('the newest bot review is repeated when it was for this input', () => {
  for (const event of ['APPROVE', 'OWNER_DECISION']) assert.deepEqual(reusable([reviewed(event)], key), { event, text: '**Checked:** fine.', sha: 'c'.repeat(40) });
  const held = bot(`${inputMarker('APPROVE', key)}## Approval withheld: the checks are not green\n\n- x\n\n---\n**Checked:** fine.\n\n---\n_footer_`);
  assert.equal(reusable([held], key).text, '**Checked:** fine.');
});

test('it is not repeated for another input, after a newer review, once dismissed, or from anyone else', () => {
  assert.equal(reusable([], key), null);
  assert.equal(reusable([reviewed('APPROVE', 'f'.repeat(64))], key), null);
  assert.equal(reusable([reviewed(), bot('**Must fix:** x', { state: 'CHANGES_REQUESTED' })], key), null);
  assert.equal(reusable([reviewed(), bot('## Reviewer unreachable')], key), null);
  assert.equal(reusable([{ ...reviewed(), state: 'DISMISSED' }], key), null);
  assert.equal(reusable([{ ...reviewed(), user: { login: 'someone' } }], key), null);
});

test('a marker that is not the first thing in the review is text, and model text cannot carry one', () => {
  assert.equal(reusable([bot(`files not read: ${inputMarker('APPROVE', key)}`)], key), null);
  assert.ok(!noMarkers(`x ${inputMarker('APPROVE', key)}`).includes('<!--'));
});
