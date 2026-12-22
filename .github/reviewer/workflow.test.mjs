/**
 * reviewer.yml: which provider is called with which key, and the hardening a public repository
 * needs on `pull_request_target`. Read as text, so the test needs no YAML parser.
 * Run with `npm run test:scripts`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const WF = readFileSync(join(ROOT, '.github/workflows/reviewer.yml'), 'utf8');
/** The workflow without its comments, so prose about what it must never do cannot satisfy or break a check. */
const CODE = WF.split('\n').filter((l) => !/^\s*#/.test(l)).join('\n');

const step = (name) => {
  const text = WF.split(/^ {6}- /m).find((t) => t.startsWith(`name: ${name}\n`));
  assert.ok(text, `reviewer.yml has the step "${name}"`);
  const [head, run] = text.split(/^ {8}run: \|?\n?/m);
  return {
    if: /^ {8}if: (.*)$/m.exec(head)?.[1] ?? '',
    env: Object.fromEntries([...head.matchAll(/^ {10}([A-Z_]+): (.*)$/gm)].map((m) => [m[1], m[2]])),
    run: (run ?? '').replace(/^ {10}/gm, ''),
  };
};
const review = step('Review');
const configured = step('Is the reviewer configured?');

/** The expression as Actions reads it: `&&`, `||`, `==` and quotes mean the same in JavaScript here. */
const at = (expr, vars, secrets = { META_KEY: 'meta-key', GROK_KEY: 'grok-key' }) =>
  new Function('vars', 'secrets', `return (${/^\$\{\{(.*)\}\}$/.exec(expr)[1]}) ?? ''`)(vars, secrets);

// ---- the provider ------------------------------------------------------------------------------

test("no variable set: Meta's address, model and key", () => {
  assert.equal(at(review.env.MODEL_URL, {}), 'https://api.meta.ai/v1/chat/completions');
  assert.equal(at(review.env.MODEL_NAME, {}), 'muse-ember-1.0');
  assert.equal(at(review.env.MODEL_KEY, {}), 'meta-key');
  assert.equal(at(review.env.MODEL_EFFORT, {}), '');
  assert.equal(at(review.env.MODEL_STREAM, {}), '');
});

test('grok: its address, key and defaults; the model and effort can be overridden', () => {
  const v = { REVIEWER_PROVIDER: 'grok' };
  assert.equal(at(review.env.MODEL_URL, v), 'https://api.x.ai/v1/chat/completions');
  assert.equal(at(review.env.MODEL_KEY, v), 'grok-key');
  assert.equal(at(review.env.MODEL_NAME, v), 'grok-4.7');
  assert.equal(at(review.env.MODEL_EFFORT, v), 'medium');
  assert.equal(at(review.env.MODEL_STREAM, v), '1');
  assert.equal(at(review.env.MODEL_NAME, { ...v, REVIEWER_MODEL: 'm' }), 'm');
  assert.equal(at(review.env.MODEL_EFFORT, { REVIEWER_EFFORT: 'low' }), 'low');
});

test("a missing key is empty, never the other company's", () => {
  for (const expr of [review.env.MODEL_KEY, configured.env.KEY]) {
    assert.ok(!at(expr, { REVIEWER_PROVIDER: 'grok' }, { META_KEY: 'meta-key', GROK_KEY: '' }));
    assert.ok(!at(expr, {}, { META_KEY: '', GROK_KEY: 'grok-key' }));
  }
});

test('an unknown provider or a missing key fails the check by name', () => {
  const run = (PROVIDER, KEY) => spawnSync('bash', ['-c', configured.run], { encoding: 'utf8', env: { ...process.env, PROVIDER, KEY, GITHUB_STEP_SUMMARY: '/dev/null' } });
  assert.equal(run('meta', 'k').status, 0);
  assert.equal(run('grok', 'k').status, 0);
  assert.match(run('grokk', 'k').stdout, /REVIEWER_PROVIDER is 'grokk'; it must be meta or grok/);
  assert.equal(run('grokk', 'k').status, 1);
  assert.match(run('grok', '').stdout, /::error::GROK_KEY is not set/);
  assert.equal(run('meta', '').status, 1, 'no key is red, never a silent pass');
});

test('the review step keeps the real exit status through `| tee`', () => {
  assert.match(review.run, /^set -o pipefail$/m);
  assert.match(review.run, /node \.github\/reviewer\/review\.mjs 2>&1 \| tee -a "\$GITHUB_STEP_SUMMARY"/);
});

// ---- the hardening -----------------------------------------------------------------------------

test('it runs on a GitHub-hosted runner, never a self-hosted one', () => {
  const runsOn = [...CODE.matchAll(/^\s*runs-on:\s*(.+)$/gm)].map((m) => m[1].trim());
  assert.deepEqual(runsOn, ['ubuntu-latest']);
  assert.doesNotMatch(CODE, /self-hosted/);
});

test('it is triggered by pull_request_target alone, and skips drafts', () => {
  assert.match(CODE, /^on:\n {2}pull_request_target:\n {4}types: \[opened, synchronize, reopened, ready_for_review\]\n\n/m);
  assert.doesNotMatch(CODE, /^\s+(pull_request|push|workflow_run|issue_comment|workflow_dispatch):/m);
  assert.match(CODE, /^ {4}if: github\.event\.pull_request\.draft == false$/m);
});

test('least privilege: exactly these permissions, all read but pull-requests', () => {
  const block = /^permissions:\n((?: {2}.+\n)+)/m.exec(CODE)?.[1] ?? '';
  assert.deepEqual(block.trim().split('\n').map((l) => l.trim()).sort(),
    ['checks: read', 'contents: read', 'pull-requests: write', 'statuses: read']);
  assert.equal((CODE.match(/^\s*permissions:/gm) ?? []).length, 1, 'no job widens them');
});

test('no secret but the provider keys and GITHUB_TOKEN', () => {
  const used = new Set([...CODE.matchAll(/secrets\.([A-Za-z0-9_]+)/g)].map((m) => m[1]));
  assert.deepEqual([...used].sort(), ['GITHUB_TOKEN', 'GROK_KEY', 'META_KEY']);
  assert.doesNotMatch(CODE, /secrets:\s*inherit|toJSON\(secrets\)/);
});

test('the checkout is the base commit, without credentials, and the head is never checked out', () => {
  const checkouts = CODE.split(/^ {6}- /m).filter((t) => /uses: actions\/checkout@/.test(t));
  assert.equal(checkouts.length, 1);
  assert.match(checkouts[0], /^\s+ref: \$\{\{ github\.sha \}\}$/m);
  assert.match(checkouts[0], /^\s+persist-credentials: false$/m);
  assert.doesNotMatch(CODE, /ref:.*(head|merge|refs\/pull)/i);
  assert.doesNotMatch(CODE, /repository: \$\{\{ github\.event\.pull_request/);
});

test('nothing from the pull request is installed, built or run', () => {
  const runs = CODE.split(/^ {6}- /m).map((t) => /^ {8}run: \|?\n?([\s\S]*)$/m.exec(t)?.[1] ?? '').join('\n');
  assert.doesNotMatch(runs, /\b(npm|npx|yarn|pnpm|bun)\b|\bmake\b|\bgit (fetch|checkout|pull)\b/);
  assert.doesNotMatch(CODE, /cache:/, 'no dependency cache: nothing is installed');
});

test('no ${{ }} expression is expanded inside a run script', () => {
  for (const t of CODE.split(/^ {6}- /m)) {
    const run = /^ {8}run: \|?\n?([\s\S]*)$/m.exec(t)?.[1] ?? '';
    assert.doesNotMatch(run, /\$\{\{/, `a run script expands an expression:\n${run}`);
  }
  assert.doesNotMatch(CODE, /pull_request\.(title|body)|head\.ref|head\.label/, 'author-written text never enters the workflow');
});

test('a step that sees a secret runs only for a branch in this repository', () => {
  const SAME_REPO = /github\.event\.pull_request\.head\.repo\.full_name == github\.repository/;
  for (const t of CODE.split(/^ {6}- /m).filter((x) => /secrets\./.test(x))) {
    const cond = /^ {8}if: (.*)$/m.exec(t)?.[1] ?? '';
    assert.match(cond, SAME_REPO, `a step with a secret has no same-repository condition:\n${t}`);
    assert.match(cond, /steps\.who\.outputs\.review == 'true'/);
  }
  assert.match(CODE, /run: node \.github\/reviewer\/eligible\.mjs/);
});

test('only the REVIEWER_* variables are read; the address, stream and effort are computed here', () => {
  const vars = new Set([...CODE.matchAll(/vars\.([A-Za-z0-9_]+)/g)].map((m) => m[1]));
  assert.deepEqual([...vars].sort(), ['REVIEWER_EFFORT', 'REVIEWER_MODEL', 'REVIEWER_PROVIDER']);
  // A variable holding the two characters '' is a non-empty, truthy string: it must never reach
  // MODEL_STREAM, which turns streaming on when it is anything but empty.
  assert.equal(at(review.env.MODEL_STREAM, { REVIEWER_PROVIDER: 'meta', MUSE_STREAM: "''" }), '');
});

test('the settings this repository has today: Meta, muse-ember-1.0, META_KEY, no stream', () => {
  const v = { REVIEWER_PROVIDER: 'meta', REVIEWER_MODEL: 'muse-ember-1.0' };
  const secrets = { META_KEY: 'meta-key' };
  assert.equal(at(review.env.MODEL_URL, v, secrets), 'https://api.meta.ai/v1/chat/completions');
  assert.equal(at(review.env.MODEL_NAME, v, secrets), 'muse-ember-1.0');
  assert.equal(at(review.env.MODEL_KEY, v, secrets), 'meta-key');
  assert.equal(at(configured.env.KEY, v, secrets), 'meta-key');
  assert.equal(at(review.env.MODEL_STREAM, v, secrets), '');
  assert.equal(at(review.env.MODEL_EFFORT, v, secrets), '');
});
