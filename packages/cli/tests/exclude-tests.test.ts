/** `scan --exclude-tests`: which files count as tests (cogniumhq/cognium-dev#1992). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { collectFiles, collectResourceFiles, isTestFile } from '../src/engine/engine.js';

const TESTS = [
  'scripts/gate.test.mjs', 'a/x.test.cjs', 'a/x.spec.cts', 'a/x.spec.mts', 'a/x.test.ts', 'a/x.spec.jsx',
  'src/tests.rs', 'src/parser_test.rs', 'tests/cli.rs',
  'src/LinqTests/Bugs/sql_regression.cs', 'FooTests/Bar.cs', 'App.Tests/Bar.cs', 'src/FooTests.cs',
];
const PRODUCTION = [
  'scripts/gate.mjs', 'a/latest.mjs', 'a/contest.cts', 'a/test.mjs',
  'src/test.rs', 'src/contests.rs', 'src/lab_tests.rs', 'src/main.rs',
  'Latest/Bar.cs', 'ABTest/Bar.cs', 'Contests/Bar.cs', 'TestsShared/Bar.cs', 'LoadTests/run.py',
];

describe('--exclude-tests', () => {
  let root: string;
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'cognium-exclude-'));
    for (const f of [...TESTS, ...PRODUCTION]) {
      mkdirSync(dirname(join(root, f)), { recursive: true });
      writeFileSync(join(root, f), '\n');
    }
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const scanned = async (excludeTests: boolean): Promise<string[]> =>
    (await collectFiles(root, { excludeTests })).map(f => relative(root, f).replace(/\\/g, '/')).sort();

  it('leaves out test files and keeps the others', async () => {
    expect(await scanned(true)).toEqual([...PRODUCTION].sort());
  });
  it.each(['tests', 'IntegrationTests', 'App.Tests'])('a checkout below a folder named %s is scanned', async parent => {
    const checkout = join(root, '..', `cognium-parent-${process.pid}`, parent, 'app');
    mkdirSync(join(checkout, 'src'), { recursive: true });
    try {
      for (const f of ['Program.cs', 'main.ts', 'app.properties', 'main.test.ts']) writeFileSync(join(checkout, 'src', f), '\n');
      const files = await collectFiles(checkout, { excludeTests: true });
      expect(files.map(f => relative(join(checkout, 'src'), f))).toEqual(['Program.cs', 'main.ts']);
      expect([...(await collectResourceFiles(checkout, { excludeTests: true })).keys()]).toEqual([join(checkout, 'src', 'app.properties')]);
    } finally {
      rmSync(join(root, '..', `cognium-parent-${process.pid}`), { recursive: true, force: true });
    }
  });
  // The CLI passes the scan path as `basePath` too, also when it is a file.
  it.each([...TESTS])('a test file given as the scan path is left out: %s', async f => {
    const path = join(root, f);
    expect(await collectFiles(path, { excludeTests: true, basePath: path })).toEqual([]);
    expect(await collectFiles(path, { excludeTests: false, basePath: path })).toEqual([path]);
  });
  it('a directory scan with the CLI\'s arguments leaves out the same files', async () => {
    const files = await collectFiles(root, { excludeTests: true, basePath: root });
    expect(files.map(f => relative(root, f).replace(/\\/g, '/')).sort()).toEqual([...PRODUCTION].sort());
  });
  it('reads Windows separators', () => {
    expect(isTestFile('C:\\w\\LinqTests\\Bugs\\a.cs')).toBe(true);
    expect(isTestFile('C:\\w\\src\\tests.rs')).toBe(true);
    expect(isTestFile('C:\\w\\Linq\\Bugs\\a.cs')).toBe(false);
  });
  it('scans all of them without the flag', async () => {
    expect(await scanned(false)).toEqual([...TESTS, ...PRODUCTION].sort());
  });
});
