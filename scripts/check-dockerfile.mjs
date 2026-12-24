#!/usr/bin/env node
/**
 * Pin check for the Dockerfile.
 *
 * The image is rebuilt from the same commit to the same bytes only if every
 * base it builds on is fixed. So the Dockerfile is refused unless:
 *
 *   1. every `FROM` names an earlier stage, or an image pinned by digest
 *      (`@sha256:` and 64 hex), directly or through an `ARG` default;
 *   2. every `ARG` whose default looks like an image reference (it has a
 *      `:` tag or an `@` digest and a `/` or a known base name) is pinned;
 *   3. the last stage switches to a user other than root before its
 *      `ENTRYPOINT`.
 *
 * Usage: node scripts/check-dockerfile.mjs [path/to/Dockerfile]
 * Exits 1 and prints one line per problem.
 */

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const PINNED = /@sha256:[a-f0-9]{64}$/;
const IMAGE_LIKE = /^[a-z0-9][a-z0-9._/-]*(:[\w.-]+)?(@sha256:[a-f0-9]+)?$/;

/** Joins continuation lines and drops comments; returns `{ line, text }` per instruction. */
function instructions(text) {
  const out = [];
  let buf = '';
  let start = 0;
  text.split('\n').forEach((raw, i) => {
    const t = raw.trim();
    if (buf === '' && (t === '' || t.startsWith('#'))) return;
    if (buf === '') start = i + 1;
    if (t.endsWith('\\')) {
      buf += t.slice(0, -1) + ' ';
      return;
    }
    buf += t;
    out.push({ line: start, text: buf });
    buf = '';
  });
  if (buf !== '') out.push({ line: start, text: buf });
  return out;
}

/** Returns the problems found in `text`; an empty array means the pins hold. */
export function checkDockerfile(text) {
  const problems = [];
  const args = new Map();
  const stages = new Set();
  let lastStage = null;

  for (const { line, text: ins } of instructions(text)) {
    const [word, ...rest] = ins.split(/\s+/);
    const op = word.toUpperCase();
    if (op === 'ARG') {
      const m = /^([A-Za-z_][A-Za-z0-9_]*)(?:=(.*))?$/.exec(rest.join(' '));
      if (!m) continue;
      if (m[2] === undefined || m[2] === '') {
        args.delete(m[1]);
        continue;
      }
      const value = m[2].replace(/^"(.*)"$/, '$1');
      args.set(m[1], value);
      if (value.includes(':') && (value.includes('/') || /^(node|debian|ubuntu|alpine|busybox)\b/.test(value)) && IMAGE_LIKE.test(value) && !PINNED.test(value)) {
        problems.push(`line ${line}: ARG ${m[1]} is an image not pinned by digest: ${value}`);
      }
    } else if (op === 'FROM') {
      const parts = rest.filter((p) => !p.startsWith('--'));
      const ref = parts[0] ?? '';
      const asIdx = parts.findIndex((p) => p.toUpperCase() === 'AS');
      const name = asIdx >= 0 ? parts[asIdx + 1] : null;
      const expanded = ref.replace(/^\$\{?([A-Za-z_][A-Za-z0-9_]*)\}?$/, (_, n) => args.get(n) ?? `<unset ${n}>`);
      if (!stages.has(ref) && !PINNED.test(expanded)) {
        problems.push(`line ${line}: FROM ${ref} is neither an earlier stage nor pinned by digest (${expanded})`);
      }
      lastStage = { name, line, user: null, entrypoint: null };
      if (name) stages.add(name);
    } else if (op === 'USER' && lastStage) {
      lastStage.user = rest.join(' ');
    } else if (op === 'ENTRYPOINT' && lastStage) {
      lastStage.entrypoint = line;
      if (!lastStage.user || /^(root|0)(:|$)/.test(lastStage.user)) {
        lastStage.rootEntrypoint = true;
      }
    }
  }

  if (!lastStage) {
    problems.push('no FROM found');
  } else if (lastStage.entrypoint === null) {
    problems.push(`the last stage (line ${lastStage.line}) has no ENTRYPOINT`);
  } else if (lastStage.rootEntrypoint) {
    problems.push(`the last stage (line ${lastStage.line}) runs its ENTRYPOINT as root: add a USER line before it`);
  }
  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const file = resolve(process.argv[2] ?? 'Dockerfile');
  const problems = checkDockerfile(readFileSync(file, 'utf8'));
  for (const p of problems) process.stdout.write(`${p}\n`);
  if (problems.length > 0) process.exit(1);
  process.stdout.write(`${file}: every base pinned by digest, runs as a non-root user\n`);
}
