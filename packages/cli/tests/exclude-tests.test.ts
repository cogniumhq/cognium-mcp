/** `scan --exclude-tests`: which files count as tests (cogniumhq/cognium-dev#1992). */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { collectFiles } from '../src/engine/engine.js';

const TESTS = [
  'scripts/gate.test.mjs', 'a/x.test.cjs', 'a/x.spec.cts', 'a/x.spec.mts', 'a/x.test.ts', 'a/x.spec.jsx',
  'src/tests.rs', 'src/parser_tests.rs', 'src/parser_test.rs', 'tests/cli.rs',
  'src/LinqTests/Bugs/sql_regression.cs', 'FooTests/Bar.cs', 'App.Tests/Bar.cs', 'src/FooTests.cs',
];
const PRODUCTION = [
  'scripts/gate.mjs', 'a/latest.mjs', 'a/contest.cts', 'a/test.mjs',
  'src/test.rs', 'src/contests.rs', 'src/main.rs',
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
  it('scans all of them without the flag', async () => {
    expect(await scanned(false)).toEqual([...TESTS, ...PRODUCTION].sort());
  });
});
