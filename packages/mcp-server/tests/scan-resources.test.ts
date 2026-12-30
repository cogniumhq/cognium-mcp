/**
 * cognium-mcp#134: `scan` forwards the tree's `*.properties` / `*.plist` to
 * the engine as `resources`, as `cognium scan` does, so a pass that resolves
 * a config-held value sees it; and an edit to such a file invalidates the
 * cached analysis.
 *
 * The Java case is the shape of OWASP BenchmarkJava's `hash` cases: the
 * algorithm is read from `benchmark.properties` at run time.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, utimesSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { ProjectCache } from '../src/cache.js';
import type { ToolContext } from '../src/tools/types.js';
import { makeScanHandler } from '../src/tools/scan.js';
import { collectResources, indexMtimes, indexResourceMtimes, indexTreeMtimes } from '../src/util/files.js';

/** Every directory the code under test lists, in order. */
const reads = vi.hoisted((): string[] => []);
vi.mock('fs', async (importOriginal) => {
  const fs = await importOriginal<typeof import('fs')>();
  const readdirSync = ((...args: Parameters<typeof fs.readdirSync>) => {
    reads.push(String(args[0]));
    return fs.readdirSync(...args);
  }) as typeof fs.readdirSync;
  return { ...fs, readdirSync };
});

const HASHER = `package demo;

public class Hasher {
    public byte[] digest(byte[] input) throws Exception {
        java.util.Properties props = new java.util.Properties();
        props.load(this.getClass().getClassLoader().getResourceAsStream("benchmark.properties"));
        String algorithm = props.getProperty("hashAlg1", "SHA512");
        java.security.MessageDigest md = java.security.MessageDigest.getInstance(algorithm);
        return md.digest(input);
    }
}
`;

let root: string;
let props: string;
let ctx: ToolContext;

interface ScanAnswer { findings: Array<{ rule_id: string; file: string; line: number }>; cacheHit: boolean }

async function scan(): Promise<ScanAnswer> {
  const r = await makeScanHandler(ctx)({ path: root });
  return r.structuredContent as unknown as ScanAnswer;
}
const weakHash = (a: ScanAnswer) => a.findings.filter((f) => f.rule_id === 'weak-hash');

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'cognium-mcp-resources-'));
  mkdirSync(join(root, 'src', 'main', 'java', 'demo'), { recursive: true });
  mkdirSync(join(root, 'src', 'main', 'resources'), { recursive: true });
  writeFileSync(join(root, 'src', 'main', 'java', 'demo', 'Hasher.java'), HASHER, 'utf8');
  props = join(root, 'src', 'main', 'resources', 'benchmark.properties');
  ctx = { cache: new ProjectCache(4) };
});

afterEach(() => {
  ctx.cache.clear();
  rmSync(root, { recursive: true, force: true });
});

describe('scan forwards resource files (cognium-mcp#134)', () => {
  it('reports weak-hash when benchmark.properties names MD5', async () => {
    writeFileSync(props, 'hashAlg1=MD5\n', 'utf8');
    const a = await scan();
    expect(weakHash(a).length).toBe(1);
    expect(weakHash(a)[0].line).toBe(8);
  }, 60_000);

  it('reports none without the properties file (the default SHA512)', async () => {
    expect(weakHash(await scan())).toEqual([]);
  }, 60_000);

  it('an edit to the properties file is not served from the cache', async () => {
    writeFileSync(props, 'hashAlg1=SHA512\n', 'utf8');
    expect(weakHash(await scan())).toEqual([]);
    expect((await scan()).cacheHit).toBe(true);
    writeFileSync(props, 'hashAlg1=MD5\n', 'utf8');
    const later = new Date(Date.now() + 5_000);
    utimesSync(props, later, later);
    const a = await scan();
    expect(a.cacheHit).toBe(false);
    expect(weakHash(a).length).toBe(1);
  }, 60_000);

  it('collects *.properties and *.plist under the root, skipping dot and build directories and large files', () => {
    writeFileSync(props, 'a=b\n', 'utf8');
    writeFileSync(join(root, 'Info.plist'), '<plist/>', 'utf8');
    mkdirSync(join(root, 'node_modules', 'x'), { recursive: true });
    writeFileSync(join(root, 'node_modules', 'x', 'skip.properties'), 'a=b\n', 'utf8');
    mkdirSync(join(root, '.idea'), { recursive: true });
    writeFileSync(join(root, '.idea', 'skip.properties'), 'a=b\n', 'utf8');
    writeFileSync(join(root, 'big.properties'), 'x'.repeat(1_000_001), 'utf8');
    const got = [...collectResources(root).keys()].sort();
    expect(got).toEqual([join(root, 'Info.plist'), props].sort());
    expect([...indexResourceMtimes(root).keys()].sort()).toEqual(got);
    // A file root carries no resources, as in the CLI.
    expect(collectResources(props).size).toBe(0);
    expect(collectResources(join(root, 'missing')).size).toBe(0);
  });
});

// A cache hit reads both indexes. Two walks made it about 46% slower on a
// 2,234-file tree (cognium-mcp#137), so one walk has to give the same two sets.
describe('one walk gives the source index and the resource index', () => {
  beforeEach(() => {
    writeFileSync(props, 'a=b\n', 'utf8');
    writeFileSync(join(root, 'Info.plist'), '<plist/>', 'utf8');
    for (const n of ['a.ts', 'b.ts', 'c.py']) writeFileSync(join(root, n), '\n', 'utf8');
    mkdirSync(join(root, 'node_modules', 'x'), { recursive: true });
    writeFileSync(join(root, 'node_modules', 'x', 'skip.properties'), 'a=b\n', 'utf8');
    writeFileSync(join(root, 'big.properties'), 'x'.repeat(1_000_001), 'utf8');
  });
  const resources = () => [join(root, 'Info.plist'), props].sort();

  it('finds what the separate walks find', () => {
    const both = indexTreeMtimes(root);
    expect(both.sources.size).toBe(4);
    expect([...both.sources]).toEqual([...indexMtimes(root)]);
    expect([...both.resources.keys()].sort()).toEqual([...collectResources(root).keys()].sort());
    expect([...both.resources.keys()].sort()).toEqual(resources());
  });

  it('maxFiles limits source files, never resource files', () => {
    for (const maxFiles of [0, 1, 2]) {
      const both = indexTreeMtimes(root, { maxFiles });
      expect(both.sources.size).toBe(maxFiles);
      expect([...both.sources]).toEqual([...indexMtimes(root, { maxFiles })]);
      expect([...both.resources.keys()].sort()).toEqual(resources());
    }
  });

  it('says once that the file limit was reached, in the same words as the source walk', () => {
    for (const maxFiles of [0, 1, 3, 4]) {
      const missed: string[] = [];
      const alone: string[] = [];
      indexTreeMtimes(root, { maxFiles, missed });
      indexMtimes(root, { maxFiles, missed: alone });
      expect(missed).toEqual(maxFiles < 4 ? [`file limit reached: only the first ${maxFiles} files were read`] : []);
      expect(missed).toEqual(alone);
    }
  });

  it('a language filter leaves the resource files in', () => {
    const both = indexTreeMtimes(root, { language: 'python' });
    expect([...both.sources.keys()]).toEqual([join(root, 'c.py')]);
    expect([...both.resources.keys()].sort()).toEqual(resources());
  });

  it('a file root or a missing root has no resource files', () => {
    expect(indexTreeMtimes(join(root, 'a.ts')).sources.size).toBe(1);
    expect(indexTreeMtimes(props)).toEqual({ sources: new Map(), resources: new Map() });
    expect(indexTreeMtimes(join(root, 'missing'))).toEqual({ sources: new Map(), resources: new Map() });
  });

  it('a cache hit reads each directory once', async () => {
    const cache = new ProjectCache(1);
    await cache.getOrCompute(root, {});
    reads.length = 0;
    expect((await cache.getOrCompute(root, {})).cacheHit).toBe(true);
    const mine = reads.filter((d) => d.startsWith(root));
    expect(mine.length).toBeGreaterThan(0);
    expect(mine.length).toBe(new Set(mine).size);
  }, 60_000);
});
