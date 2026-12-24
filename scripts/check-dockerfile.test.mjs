/**
 * Tests for scripts/check-dockerfile.mjs, and the check run on the repo's own
 * Dockerfile. Run with `npm run test:scripts`.
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkDockerfile } from './check-dockerfile.mjs';

const REPO = dirname(dirname(fileURLToPath(import.meta.url)));
const D = 'sha256:' + 'a'.repeat(64);

test("the repo's Dockerfile passes", () => {
  assert.deepEqual(checkDockerfile(readFileSync(join(REPO, 'Dockerfile'), 'utf8')), []);
});

test('a pinned base through an ARG default and earlier stages pass', () => {
  const text = [
    `ARG NODE_IMAGE=node:22-bookworm-slim@${D}`,
    'FROM ${NODE_IMAGE} AS build',
    'RUN true',
    'FROM build AS server',
    'USER node',
    'ENTRYPOINT ["node", "x.js"]',
  ].join('\n');
  assert.deepEqual(checkDockerfile(text), []);
});

test('a base pinned by tag only is refused', () => {
  const problems = checkDockerfile('FROM node:22-bookworm-slim\nUSER node\nENTRYPOINT ["node"]\n');
  assert.equal(problems.length, 1);
  assert.match(problems[0], /not pinned by digest|neither an earlier stage/);
});

test('an ARG image default with a tag only is refused, and so is the FROM using it', () => {
  const problems = checkDockerfile('ARG IMG=ghcr.io/x/y:1.0\nFROM ${IMG}\nUSER 1000\nENTRYPOINT ["y"]\n');
  assert.equal(problems.length, 2);
  assert.match(problems[0], /ARG IMG/);
});

test('an ARG with no default leaves the FROM unpinned', () => {
  const problems = checkDockerfile('ARG IMG\nFROM ${IMG}\nUSER 1000\nENTRYPOINT ["y"]\n');
  assert.equal(problems.length, 1);
  assert.match(problems[0], /<unset IMG>/);
});

test('a last stage with no USER, or USER root, is refused', () => {
  const base = `FROM node@${D}\n`;
  assert.match(checkDockerfile(base + 'ENTRYPOINT ["node"]\n')[0], /as root/);
  assert.match(checkDockerfile(base + 'USER root\nENTRYPOINT ["node"]\n')[0], /as root/);
  assert.match(checkDockerfile(base + 'USER 0:0\nENTRYPOINT ["node"]\n')[0], /as root/);
  assert.deepEqual(checkDockerfile(base + 'USER 1000:1000\nENTRYPOINT ["node"]\n'), []);
});

test('a last stage with no ENTRYPOINT is refused', () => {
  assert.match(checkDockerfile(`FROM node@${D}\nUSER node\n`)[0], /no ENTRYPOINT/);
});

test('continuation lines and comments are read as one instruction', () => {
  const text = [
    '# a comment',
    `ARG NODE_IMAGE=node:22@${D}`,
    'FROM ${NODE_IMAGE} \\',
    '  AS server',
    'RUN a \\',
    ' && b',
    'USER node',
    'ENTRYPOINT ["node"]',
  ].join('\n');
  assert.deepEqual(checkDockerfile(text), []);
});
