/** `scan --settings-files`: YAML, `.env` and build files go to circle-ir; without it nothing changes. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { collectResourceFiles, readsSettingsFile } from '../src/engine/engine.js';
import type { ScanResult } from '../src/engine/formatters.js';
import { cognium } from './helpers.js';

// Made up here, so that no line of this file looks like a committed password.
const VALUE = ['Vq7tLr2', 'mXw9Kz4', 'Hb'].join('');
const FILES: Record<string, string> = {
  'src/main.py': 'print("hello")\n',
  'conf/application.yml': `datasource:\n  password: ${VALUE}\n`,
  'app.properties': `db.password=${VALUE}\n`,
  '.env': `DB_PASSWORD=${VALUE}\n`,
  'k8s/config.yaml': `data:\n  DB_PASSWORD: ${VALUE}\n`,
  'pom.xml': '<project/>\n',
  '.hidden/secret.yml': `password: ${VALUE}\n`,
  'node_modules/x/config.yml': `password: ${VALUE}\n`,
  'big.yaml': `# ${'x'.repeat(1_000_001)}\n`,
};

interface Report {
  results: Array<{ file: string; error?: string; vulnerabilities: Array<{ type: string; line: number; cwe?: string }> }>;
  coverage: { complete: boolean };
}

describe('scan --settings-files', () => {
  let root: string;
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'cognium-settings-'));
    for (const [f, text] of Object.entries(FILES)) {
      mkdirSync(dirname(join(root, f)), { recursive: true });
      writeFileSync(join(root, f), text);
    }
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  const rel = (f: string): string => relative(root, f).replace(/\\/g, '/');
  const names = (files: Iterable<string>): string[] => [...files].map(rel).sort();
  const scan = (target: string, ...flags: string[]): { code: number; stdout: string; found: string[]; report: Report } => {
    const r = cognium(['scan', target, '-f', 'json', '-q', ...flags]);
    const report = JSON.parse(r.stdout) as Report;
    const found = report.results.flatMap(x => x.vulnerabilities.filter(v => v.cwe === 'CWE-798').map(v => `${rel(x.file)}:${v.line}`)).sort();
    return { ...r, found, report };
  };

  it('reports passwords in YAML and .env files', () => {
    const { code, found, stdout } = scan(root, '--settings-files');
    expect(found).toEqual(['.env:1', 'app.properties:1', 'conf/application.yml:2']);
    expect(code).toBe(1);
    expect(stdout).not.toContain(VALUE);
  });

  it('is off by default', () => {
    const { found, report } = scan(root);
    expect(found).toEqual(['app.properties:1']);
    expect(report.results.map(r => rel(r.file)).sort()).toEqual(['app.properties', 'src/main.py']);
  });

  it('says that a settings file over 1 MB was not read', () => {
    const { report } = scan(root, '--settings-files');
    expect(report.results.find(r => rel(r.file) === 'big.yaml')?.error).toBe('settings file over 1 MB; file skipped');
    expect(report.coverage.complete).toBe(false);
    expect(cognium(['scan', join(root, 'big.yaml'), '--settings-files', '-q', '--fail-on-partial']).code).toBe(3);
  });

  it('a big file circle-ir passes over does not make the scan incomplete', () => {
    const dir = join(root, 'other');
    mkdirSync(join(dir, 'k8s'), { recursive: true });
    try {
      writeFileSync(join(dir, 'main.py'), 'print("hello")\n');
      writeFileSync(join(dir, 'k8s', 'big.yaml'), FILES['big.yaml']);
      const { code, report } = scan(dir, '--settings-files', '--fail-on-partial');
      expect(report.coverage.complete).toBe(true);
      expect(code).toBe(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('still counts a file circle-ir passes over as not analysed', () => {
    const text = cognium(['scan', root, '--settings-files', '-v']).stdout;
    expect(text).toMatch(/1 file\(s\) skipped: no analyser[^\n]*\.yaml/);
    expect(readsSettingsFile(join(root, 'k8s/config.yaml'))).toBe(false);
    expect(readsSettingsFile(join(root, 'conf/application.yml'))).toBe(true);
    expect(readsSettingsFile(join(root, 'pom.xml'))).toBe(true);
  });

  it('scans one settings file, or a folder that holds nothing else', () => {
    expect(scan(join(root, '.env'), '--settings-files').found).toEqual(['.env:1']);
    expect(scan(join(root, 'conf'), '--settings-files').found).toEqual(['conf/application.yml:2']);
    expect(cognium(['scan', join(root, 'conf'), '-q']).code).toBe(2);
    expect(cognium(['scan', join(root, 'pom.xml'), '--settings-files', '-q']).code).toBe(2);
  });

  it('follows the skip rules and the include and exclude patterns', async () => {
    const all = { basePath: root, settingsFiles: true };
    const notRead: ScanResult[] = [];
    expect(names((await collectResourceFiles(root, { ...all, notRead })).keys()))
      .toEqual(['.env', 'app.properties', 'conf/application.yml', 'k8s/config.yaml', 'pom.xml']);
    expect(names(notRead.map(r => r.file))).toEqual(['big.yaml']);
    expect(names((await collectResourceFiles(root, { ...all, excludePatterns: ['conf/**', '.env'] })).keys()))
      .toEqual(['app.properties', 'k8s/config.yaml', 'pom.xml']);
    // `include` never limited *.properties; it limits what the flag adds.
    expect(names((await collectResourceFiles(root, { ...all, includePatterns: ['conf/**'] })).keys()))
      .toEqual(['app.properties', 'conf/application.yml']);
    expect(names((await collectResourceFiles(root, { basePath: root })).keys())).toEqual(['app.properties']);
  });
});
