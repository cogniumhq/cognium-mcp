/**
 * `entries --facts-arrow`: the facts@2 relations as Arrow IPC files plus
 * `manifest.json`, for Java, TypeScript and JavaScript trees. Python and Go
 * have no fact builder in the engine yet, so they are refused (exit 2) before
 * any file is read, as is `--facts-scheme facts@1` on a non-Java tree.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { FACTS2_RELATION_NAMES } from 'circle-ir';
import { cognium, PKG } from './helpers.js';

const SERVER_FIX = join(PKG, '..', 'mcp-server', 'tests', 'fixtures');
const TS_TREE = join(SERVER_FIX, 'graph-facts', 'head');
const PY_TREE = join(SERVER_FIX, 'graph-facts-python', 'head');
const JAVA_TREE = join(SERVER_FIX, 'graph-facts-java', 'head');

interface Manifest {
  facts: string;
  ids: string;
  source?: string;
  engine?: string;
  relations: Record<string, { file: string; rows: number }>;
}

let work: string;
beforeAll(() => { work = mkdtempSync(join(tmpdir(), 'cognium-facts-')); });
afterAll(() => { rmSync(work, { recursive: true, force: true }); });

function readFacts(dir: string): Manifest {
  const manifest = JSON.parse(readFileSync(join(dir, 'manifest.json'), 'utf8')) as Manifest;
  const files = readdirSync(dir).sort();
  expect(files).toEqual([...FACTS2_RELATION_NAMES.map((r) => `${r}.arrow`), 'manifest.json'].sort());
  for (const r of FACTS2_RELATION_NAMES) {
    expect(manifest.relations[r]?.file).toBe(`${r}.arrow`);
    // An Arrow IPC file starts and ends with the magic bytes.
    const bytes = readFileSync(join(dir, `${r}.arrow`));
    expect(bytes.subarray(0, 6).toString('latin1')).toBe('ARROW1');
  }
  return manifest;
}

describe('entries --facts-arrow', () => {
  it('writes facts@2 for a TypeScript tree, and the report is unchanged', () => {
    const out = join(work, 'ts');
    const plain = cognium(['entries', TS_TREE, '-l', 'typescript', '-f', 'json']);
    const withFacts = cognium(['entries', TS_TREE, '-l', 'typescript', '-f', 'json', '--facts-arrow', out]);
    expect(withFacts.code, withFacts.stderr).toBe(0);
    expect(withFacts.stdout).toBe(plain.stdout);
    expect(withFacts.stderr).toContain('Wrote facts@2');
    const m = readFacts(out);
    expect(m.facts).toBe('facts@2');
    expect(m.ids).toBe('ids@0.1');
    expect(m.source).toBe('ts-call-edges@0.1');
    expect(m.engine).toMatch(/^circle-ir@\d+\.\d+\.\d+/);
    expect(m.relations.files.rows).toBeGreaterThan(0);
    expect(m.relations.decl.rows).toBeGreaterThan(0);
    expect(m.relations.call.rows).toBeGreaterThan(0);
  });

  it('writes the same bytes twice (deterministic)', () => {
    const a = join(work, 'ts-a');
    const b = join(work, 'ts-b');
    expect(cognium(['entries', TS_TREE, '-l', 'ts', '--facts-arrow', a]).code).toBe(0);
    expect(cognium(['entries', TS_TREE, '-l', 'ts', '--facts-arrow', b]).code).toBe(0);
    for (const f of readdirSync(a)) expect(readFileSync(join(b, f)).equals(readFileSync(join(a, f)))).toBe(true);
  });

  it('writes facts@2 for a JavaScript tree, the language picked from the files', () => {
    const tree = join(work, 'js-tree');
    mkdirSync(join(tree, 'lib'), { recursive: true });
    writeFileSync(join(tree, 'package.json'), JSON.stringify({ name: 'js-fixture', version: '1.0.0', main: 'lib/index.js' }));
    writeFileSync(join(tree, 'lib', 'index.js'), "const { trim } = require('./util');\nfunction main(x) { return trim(x); }\nmodule.exports = { main };\n");
    writeFileSync(join(tree, 'lib', 'util.js'), 'function trim(s) { return s.trim(); }\nmodule.exports = { trim };\n');
    const out = join(work, 'js');
    const r = cognium(['entries', tree, '--facts-arrow', out]);
    expect(r.code, r.stderr).toBe(0);
    const m = readFacts(out);
    expect(m.facts).toBe('facts@2');
    expect(m.relations.files.rows).toBe(2);
    expect(m.relations.decl.rows).toBeGreaterThan(0);
  });

  it('still writes facts@2 for a Java tree', () => {
    const out = join(work, 'java');
    const r = cognium(['entries', JAVA_TREE, '-l', 'java', '--facts-arrow', out]);
    expect(r.code, r.stderr).toBe(0);
    expect(readFacts(out).source).toBe('java-graph@0.1');
  });

  it('refuses a Python tree with a clear message, writing nothing', () => {
    const out = join(work, 'py');
    for (const args of [['-l', 'python'], []]) {
      const r = cognium(['entries', PY_TREE, ...args, '--facts-arrow', out]);
      expect(r.code).toBe(2);
      expect(r.stderr).toContain('--facts-arrow is available for Java, TypeScript and JavaScript trees only');
      expect(r.stderr).toContain('Python');
    }
    expect(existsSync(out)).toBe(false);
  });

  it('refuses --facts-scheme facts@1 on a TypeScript tree', () => {
    const out = join(work, 'ts-f1');
    for (const args of [['-l', 'typescript'], []]) {
      const r = cognium(['entries', TS_TREE, ...args, '--facts-arrow', out, '--facts-scheme', 'facts@1']);
      expect(r.code).toBe(2);
      expect(r.stderr).toContain('--facts-scheme facts@1 is available for Java trees only');
    }
    expect(existsSync(out)).toBe(false);
  });
});
