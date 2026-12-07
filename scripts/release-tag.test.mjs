/**
 * Tests for scripts/release-tag.mjs and the release workflow it serves.
 *
 * Run with `npm run test:scripts`. The resolver is tested on throwaway trees;
 * the last tests read this repository, so a new publishable workspace or a
 * new tag prefix cannot be added in one place and forgotten in the other.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PACKAGES, RELEASED_ELSEWHERE, resolveTag } from './release-tag.mjs';

const REPO = dirname(dirname(fileURLToPath(import.meta.url)));

const cleanup = [];
test.after(() => { for (const d of cleanup) rmSync(d, { recursive: true, force: true }); });

function tree(manifest = {}) {
  const root = mkdtempSync(join(tmpdir(), 'release-tag-'));
  cleanup.push(root);
  mkdirSync(join(root, 'packages', 'mcp-server'), { recursive: true });
  writeFileSync(
    join(root, 'packages', 'mcp-server', 'package.json'),
    JSON.stringify({
      name: '@cognium/mcp-server',
      version: '0.9.0',
      dependencies: { '@cognium/code-facts': '0.1.0', 'circle-ir': '4.20.0', zod: '^4.6.7' },
      ...manifest,
    }),
  );
  return root;
}

test('resolves the tag to the server package', () => {
  assert.deepEqual(resolveTag('mcp-server-v0.9.0', tree()), {
    dir: 'packages/mcp-server',
    name: '@cognium/mcp-server',
    version: '0.9.0',
    distTag: 'latest',
    // circle-ir and code-facts are published from another repository.
    requires: [],
  });
});

test('a prerelease publishes to next', () => {
  assert.equal(resolveTag('mcp-server-v1.0.0-rc.1', tree({ version: '1.0.0-rc.1' })).distTag, 'next');
});

test('refuses a tag whose version is not the one in package.json', () => {
  assert.throws(() => resolveTag('mcp-server-v0.9.1', tree()), /says 0\.9\.1, but packages\/mcp-server\/package\.json says 0\.9\.0/);
});

test('refuses an unknown prefix and a bad version', () => {
  const root = tree();
  assert.throws(() => resolveTag('circle-ir-v4.20.0', root), /not a release tag/);
  assert.throws(() => resolveTag('v0.9.0', root), /not a release tag/);
  assert.throws(() => resolveTag('mcp-server-v0.9', root), /semantic version/);
});

test('refuses a private workspace', () => {
  assert.throws(() => resolveTag('mcp-server-v0.9.0', tree({ private: true })), /private/);
});

test('every publishable workspace in this repo has a tag prefix or its own workflow', () => {
  const publishable = readdirSync(join(REPO, 'packages'))
    .map((d) => `packages/${d}`)
    .filter((d) => existsSync(join(REPO, d, 'package.json')))
    .filter((d) => !JSON.parse(readFileSync(join(REPO, d, 'package.json'), 'utf8')).private);
  const covered = [...Object.values(PACKAGES), ...Object.keys(RELEASED_ELSEWHERE)];
  assert.deepEqual([...publishable].sort(), covered.sort());
});

test('the release workflow triggers on exactly these tag prefixes', () => {
  const workflow = readFileSync(join(REPO, '.github', 'workflows', 'release.yml'), 'utf8');
  const tags = workflow.slice(workflow.indexOf('tags:'), workflow.indexOf('permissions:'));
  const patterns = [...tags.matchAll(/^\s*-\s*'([^']+)-v\*'/gm)].map((m) => m[1]);
  assert.deepEqual(patterns.sort(), Object.keys(PACKAGES).sort());
});
