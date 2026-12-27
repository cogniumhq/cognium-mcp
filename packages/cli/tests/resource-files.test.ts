/**
 * `collectResourceFiles` hands the engine every file circle-ir's
 * `isProjectResourceFile` accepts (so a future engine rule that reads a
 * resource, e.g. an OpenAPI handler rule over `openapi.yaml`, takes effect
 * with no CLI change), while keeping the directory skip rules, the
 * `MAX_RESOURCE_BYTES` size cap (a huge YAML must not stall the scan) and the
 * engine's own exclusions (lockfiles).
 */
import { test, expect, describe, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { MAX_RESOURCE_BYTES } from 'circle-ir';
import { collectResourceFiles } from '../src/engine/engine.js';

let root: string;

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'cog-res-'));
  // Accepted resources.
  writeFileSync(join(root, 'openapi.yaml'), 'openapi: 3.0.0\n');
  writeFileSync(join(root, 'config.yml'), 'a: 1\n');
  writeFileSync(join(root, 'app.properties'), 'key=value\n'); // already forwarded before this change
  writeFileSync(join(root, 'package.json'), '{"name":"x"}\n');
  writeFileSync(join(root, '.env'), 'FOO=bar\n'); // dot-resource, reached via isDotResourceName
  // Not resources / excluded.
  writeFileSync(join(root, 'handlers.py'), 'def h():\n    pass\n'); // source file, not a resource
  writeFileSync(join(root, '.gitignore'), 'dist\n'); // dot-file that is not a resource
  writeFileSync(join(root, 'pnpm-lock.yaml'), 'lockfileVersion: 9\n'); // lockfile — engine skips it
  writeFileSync(join(root, 'big.yaml'), 'x: ' + 'a'.repeat(MAX_RESOURCE_BYTES + 1) + '\n'); // over the cap
  // Skip-directory contents are not collected.
  mkdirSync(join(root, 'node_modules'));
  writeFileSync(join(root, 'node_modules', 'dep.yaml'), 'a: 1\n');
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('collectResourceFiles', () => {
  test('collects every file isProjectResourceFile accepts, and nothing else', async () => {
    const files = await collectResourceFiles(root);
    const names = new Set([...files.keys()].map((p) => p.slice(root.length + 1)));

    // Accepted.
    expect(names.has('openapi.yaml')).toBe(true);
    expect(names.has('config.yml')).toBe(true);
    expect(names.has('app.properties')).toBe(true); // regression guard: the old set still flows
    expect(names.has('package.json')).toBe(true);
    expect(names.has('.env')).toBe(true);

    // Not accepted / excluded.
    expect(names.has('handlers.py')).toBe(false); // source, handled by collectFiles
    expect(names.has('.gitignore')).toBe(false); // dot-file, not a resource
    expect(names.has('pnpm-lock.yaml')).toBe(false); // lockfile — engine excludes it
    expect(names.has('big.yaml')).toBe(false); // over MAX_RESOURCE_BYTES
    expect([...names].some((n) => n.includes('node_modules'))).toBe(false); // skip directory

    // The map carries the file text, keyed by full path.
    expect(files.get(join(root, 'openapi.yaml'))).toBe('openapi: 3.0.0\n');
  });

  test('the OpenAPI fixture yields the YAML as a resource (the finding itself needs the engine rule)', async () => {
    // K2's yaml-check shape: openapi.yaml + handlers.py. The CLI's job is only
    // to put openapi.yaml into resources; the command_injection finding appears
    // once circle-ir ships the OpenAPI handler rule, so it is not asserted here.
    const dir = mkdtempSync(join(tmpdir(), 'cog-oas-'));
    try {
      writeFileSync(join(dir, 'openapi.yaml'), 'openapi: 3.0.0\npaths: {}\n');
      writeFileSync(join(dir, 'handlers.py'), 'import os\ndef run(cmd):\n    os.system(cmd)\n');
      const files = await collectResourceFiles(dir);
      const names = [...files.keys()].map((p) => p.slice(dir.length + 1));
      expect(names).toEqual(['openapi.yaml']);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
