#!/usr/bin/env node
/**
 * Write THIRD_PARTY_NOTICES.md for the published `cognium` package:
 * every runtime dependency with its version and licence, and each circle-ir
 * grammar wasm with its size and SHA-256. Run by `npm run build`.
 */
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync, existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const pkgRoot = join(here, '..');
const require_ = createRequire(join(pkgRoot, 'package.json'));
const pkg = JSON.parse(readFileSync(join(pkgRoot, 'package.json'), 'utf8'));

function pkgDir(name) {
  try { return dirname(require_.resolve(`${name}/package.json`)); } catch { /* exports without package.json */ }
  let d = dirname(require_.resolve(name));
  while (!existsSync(join(d, 'package.json')) || JSON.parse(readFileSync(join(d, 'package.json'), 'utf8')).name !== name) {
    const up = dirname(d);
    if (up === d) throw new Error(`cannot find package.json for ${name}`);
    d = up;
  }
  return d;
}

const seen = new Map();
function walk(name) {
  if (seen.has(name)) return;
  let dir;
  try { dir = pkgDir(name); } catch { return; }
  const p = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'));
  seen.set(name, { version: p.version, license: typeof p.license === 'string' ? p.license : JSON.stringify(p.license ?? 'UNKNOWN'), dir });
  for (const dep of Object.keys(p.dependencies ?? {})) walk(dep);
}
for (const dep of Object.keys(pkg.dependencies ?? {})) walk(dep);

const lines = [
  '# Third-party notices',
  '',
  `\`cognium\` ${pkg.version} is MIT. It installs the packages below (versions as resolved at build). The optional \`circle-ir-ai\` module is not part of this package and is under its own terms (PolyForm-NC).`,
  '',
  '| Package | Version | Licence |',
  '| --- | --- | --- |',
];
for (const [name, v] of [...seen.entries()].sort(([a], [b]) => a.localeCompare(b))) lines.push(`| ${name} | ${v.version} | ${v.license} |`);

const circle = seen.get('circle-ir');
if (circle) {
  const wasmDir = join(circle.dir, 'dist', 'wasm');
  if (existsSync(wasmDir)) {
    lines.push('', `## Parser grammars shipped by circle-ir ${circle.version}`, '', '| File | Bytes | SHA-256 |', '| --- | ---: | --- |');
    for (const f of readdirSync(wasmDir).filter((f) => f.endsWith('.wasm')).sort()) {
      const buf = readFileSync(join(wasmDir, f));
      lines.push(`| ${f} | ${buf.length} | ${createHash('sha256').update(buf).digest('hex')} |`);
    }
    lines.push('', 'The tree-sitter runtime and grammars are MIT-licensed (tree-sitter and its grammar projects).');
  }
}
for (const [name, v] of seen) {
  const notice = ['NOTICE', 'NOTICE.md', 'NOTICE.txt'].map((n) => join(v.dir, n)).find(existsSync);
  if (notice) lines.push('', `## NOTICE of ${name} ${v.version}`, '', '```', readFileSync(notice, 'utf8').trim(), '```');
}
writeFileSync(join(pkgRoot, 'THIRD_PARTY_NOTICES.md'), lines.join('\n') + '\n');
console.log(`THIRD_PARTY_NOTICES.md: ${seen.size} packages`);
