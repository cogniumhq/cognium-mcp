/**
 * `scan` on a directory, end to end (cognium-mcp#159 review):
 *  - the resource files the engine now reads (YAML, build manifests) are no
 *    longer also counted as "skipped: no analyser" (blocker 2);
 *  - circle-ir's noisy `hardcoded-credential` rule is held back on the
 *    newly-forwarded resource types (compose, `.env`) while kept on
 *    `*.properties`, as before this change (blocker 1).
 */
import { test, expect, describe, beforeAll, afterAll } from 'vitest';
import { Bun, TEST_DIR } from './bun-compat.js';
import { mkdtempSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join, resolve } from 'path';
import { MAX_RESOURCE_BYTES } from 'circle-ir';

const CLI = resolve(TEST_DIR, '../src/cli.ts');

interface Report {
  summary: { unsupportedFiles: number; unsupportedFilesByExtension: Record<string, number> };
  results: Array<{ file: string; vulnerabilities: Array<{ type: string }> }>;
}

async function scanJson(dir: string): Promise<Report> {
  const out = join(dir, 'report.json');
  const proc = Bun.spawn(['bun', 'run', CLI, 'scan', dir, '-f', 'json', '-q', '-o', out], {
    stdout: 'pipe', stderr: 'pipe', env: { ...process.env, NO_COLOR: '1' }, cwd: dir,
  });
  await proc.exited;
  return JSON.parse(await Bun.file(out).text()) as Report;
}

let root: string;
let report: Report;

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), 'cog-resscan-'));
  // Newly-forwarded config files that circle-ir's config-secrets flags.
  writeFileSync(join(root, 'docker-compose.yml'), 'services:\n  db:\n    environment:\n      POSTGRES_PASSWORD: password\n');
  writeFileSync(join(root, '.env'), 'DB_PASSWORD=supersecret123\n');
  // Legacy resource: keeps its hardcoded-credential finding, as before.
  writeFileSync(join(root, 'app.properties'), 'db.password=letmein\n');
  // A YAML the engine reads as a resource but no per-file analyser handles.
  writeFileSync(join(root, 'openapi.yaml'), 'openapi: 3.0.0\npaths: {}\n');
  // A genuinely unsupported file, so the skipped-count still has something.
  writeFileSync(join(root, 'README.md'), '# hi\n');
  // A source file, so the scan has something to analyse.
  writeFileSync(join(root, 'app.py'), 'def h():\n    pass\n');

  const out = join(root, 'report.json');
  const proc = Bun.spawn(['bun', 'run', CLI, 'scan', root, '-f', 'json', '-q', '-o', out], {
    stdout: 'pipe', stderr: 'pipe', env: { ...process.env, NO_COLOR: '1' }, cwd: root,
  });
  await proc.exited;
  report = JSON.parse(await Bun.file(out).text()) as Report;
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

const credOn = (name: string): boolean =>
  (report.results.find((r) => r.file.endsWith(name))?.vulnerabilities ?? []).some((v) => v.type === 'hardcoded-credential');

describe('scan: resource files (#159)', () => {
  test('a resource the engine reads is not also counted as "no analyser"', () => {
    const exts = Object.keys(report.summary.unsupportedFilesByExtension);
    expect(exts).not.toContain('.yaml');
    expect(exts).not.toContain('.yml');
    expect(report.summary.unsupportedFilesByExtension['.md']).toBe(1); // a real unsupported type still counts
  });

  test('hardcoded-credential is held back on compose and .env, kept on .properties', () => {
    expect(credOn('docker-compose.yml')).toBe(false);
    expect(credOn('.env')).toBe(false);
    expect(credOn('app.properties')).toBe(true);
  });

  test('a resource too large to read is counted as unsupported, not dropped silently', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'cog-big-'));
    try {
      writeFileSync(join(dir, 'big.yaml'), 'x: ' + 'a'.repeat(MAX_RESOURCE_BYTES + 1) + '\n');
      writeFileSync(join(dir, 'app.py'), 'def h():\n    pass\n');
      const doc = await scanJson(dir);
      expect(doc.summary.unsupportedFilesByExtension['.yaml']).toBe(1);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
