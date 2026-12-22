/**
 * Who the reviewer reviews: branches in this repository, not forks, not drafts.
 * Run with `npm run test:scripts`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { eligibility } from './eligible.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = 'cogniumhq/cognium-mcp';
const pr = (headRepo, draft = false) => ({ draft, head: { repo: headRepo === null ? null : { full_name: headRepo } } });

test('a ready pull request from a branch in this repository is reviewed', () => {
  assert.deepEqual(eligibility(pr(REPO), REPO), { review: true, reason: 'same-repo', note: '' });
});

test('GitHub compares owner and name case-insensitively, and so does this', () => {
  assert.equal(eligibility(pr('CogniumHQ/Cognium-MCP'), REPO).review, true);
});

test('a fork is not reviewed, and the note says why and who reviews it instead', () => {
  const d = eligibility(pr('someone/cognium-mcp'), REPO);
  assert.equal(d.review, false);
  assert.equal(d.reason, 'fork');
  assert.match(d.note, /someone\/cognium-mcp/);
  assert.match(d.note, /posted no verdict/);
  assert.match(d.note, /maintainer reviews/);
});

test('a fork is not reviewed even when it is a draft: the fork is the reason given', () => {
  assert.equal(eligibility(pr('someone/cognium-mcp', true), REPO).reason, 'fork');
});

test('a fork whose repository was deleted is not this repository', () => {
  const d = eligibility(pr(null), REPO);
  assert.equal(d.review, false);
  assert.equal(d.reason, 'fork');
  assert.match(d.note, /deleted repository/);
});

test('a name that only starts or ends like this repository is a different repository', () => {
  for (const other of [`${REPO}-fork`, `x${REPO}`, 'cogniumhq/cognium-mcp2', 'cogniumhq', '']) {
    assert.equal(eligibility(pr(other), REPO).review, false, other);
  }
});

test('a draft is not reviewed until it is marked ready', () => {
  const d = eligibility(pr(REPO, true), REPO);
  assert.equal(d.review, false);
  assert.equal(d.reason, 'draft');
});

test('no pull request, or no repository to compare with, is never a review', () => {
  assert.equal(eligibility(undefined, REPO).review, false);
  assert.equal(eligibility(null, REPO).reason, 'no-pull-request');
  assert.equal(eligibility(pr(REPO), '').review, false);
  assert.equal(eligibility(pr(REPO), undefined).review, false);
});

/** Run eligible.mjs as the workflow does, on a written event payload. */
const asStep = (pullRequest, repository = REPO) => {
  const dir = mkdtempSync(join(tmpdir(), 'mcp-rev-eligible-'));
  try {
    const event = join(dir, 'event.json');
    const output = join(dir, 'output');
    const summary = join(dir, 'summary');
    writeFileSync(event, JSON.stringify({ pull_request: pullRequest }));
    writeFileSync(output, '');
    writeFileSync(summary, '');
    const r = spawnSync(process.execPath, [join(HERE, 'eligible.mjs')], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, GITHUB_EVENT_PATH: event, GITHUB_REPOSITORY: repository, GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: summary },
    });
    return { status: r.status, stdout: r.stdout, output: readFileSync(output, 'utf8'), summary: readFileSync(summary, 'utf8') };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

test('as a step: a same-repository pull request sets review=true and writes no note', () => {
  const r = asStep(pr(REPO));
  assert.equal(r.status, 0);
  assert.equal(r.output, 'review=true\n');
  assert.equal(r.summary, '');
});

test('as a step: a fork sets review=false, ends green, and leaves the note in the summary', () => {
  const r = asStep(pr('someone/cognium-mcp'));
  assert.equal(r.status, 0);
  assert.equal(r.output, 'review=false\n');
  assert.match(r.summary, /### reviewer outcome: not-eligible/);
  assert.match(r.summary, /someone\/cognium-mcp/);
  assert.match(r.stdout, /::notice title=reviewer skipped::/);
});
