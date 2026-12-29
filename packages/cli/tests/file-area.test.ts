/** Findings outside the product: which files count, and what a scan does with them. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import { FileAreas } from '../src/engine/file-area.js';
import { cognium } from './helpers.js';

const dirs: string[] = [];
function project(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'cognium-area-'));
  dirs.push(root);
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, f)), { recursive: true });
    writeFileSync(join(root, f), text);
  }
  return root;
}
const areaOf = (file: string, others: Record<string, string> = {}, text = ''): string | undefined => {
  const root = project({ 'package.json': '{}', ...others, [file]: text });
  return new FileAreas(root).of(join(root, file));
};
afterAll(() => dirs.forEach(d => rmSync(d, { recursive: true, force: true })));

describe('FileAreas', () => {
  it.each([
    'test/plugins/link.ts', 'app/tests/helpers.py', 'src/__tests__/a.ts', 'pkg/testdata/a.html', 'cypress/a.ts',
    'src/test/java/a/B.java', 'src/it/java/a/B.java', 'src/integrationTest/java/a/B.java', 'App.Tests/Bar.cs', 'App.UnitTests/Bar.cs',
    'src/a.test.ts', 'src/a.spec.mjs', 'app/test_views.py', 'app/views_test.py', 'conftest.py', 'pkg/a_test.go', 'src/a_test.rs', 'src/tests.rs',
    'a/FooTest.java', 'a/FooTests.cs', 'a/FooIT.java', 'spec/models/a.rb', 'app/a_spec.rb',
  ])('a test: %s', f => expect(areaOf(f)).toBe('test'));

  it.each([
    'src/main/java/org/x/test/Runner.java', 'src/main/java/org/x/LoadTest.java', 'src/main/java/org/x/tests/A.java',
    'app/latest_news.py', 'app/contest.py', 'app/testing.py', 'src/latest.ts', 'a/Audit.java', 'a/AUDIT.java', 'a/SPLIT.java', 'a/Latest.java', 'a/Contest.cs',
    'app/spec/openapi.py', 'src/attest/a.ts', 'src/settings/base.py', 'src/settings/local.py', 'src/config/index.ts', 'src/config/production.ts', 'src/dev/index.ts',
  ])('product: %s', f => expect(areaOf(f)).toBeUndefined());

  it.each(['app/settings/dev.py', 'config/development.js', 'app/settings_dev.py', 'server/plugins/dev-server.ts', 'webpack.dev.js'])(
    'development settings: %s', f => expect(areaOf(f)).toBe('dev-settings'));

  it.each([
    ['scripts/run.sh', ''],
    ['scripts/db/run.py', ''],
    ['script/release.js', "const fs = require('fs');"],
    ['scripts/release.mjs', "import { spawn } from 'node:child_process';"],
  ])('a helper script: %s', (f, text) => expect(areaOf(f, {}, text)).toBe('helper-script'));
  it('a helper script of a package in the project', () => {
    expect(areaOf('packages/a/scripts/run.sh', { 'packages/a/package.json': '{}' })).toBe('helper-script');
  });

  it.each([
    ['a script a web page loads', 'scripts/main.js', {}, 'document.title = location.hash'],
    ['a page', 'scripts/a.html', {}, ''],
    ['scripts/ inside the code', 'src/scripts/run.sh', {}, ''],
    ['the scripts folder of ASP.NET', 'Scripts/site.js', {}, "require('fs')"],
    ['run in the image', 'scripts/start.sh', { Dockerfile: 'FROM a\nCMD ["./scripts/start.sh"]\n' }, ''],
    ['copied into the image with its folder', 'scripts/start.sh', { 'docker/web.Dockerfile': 'FROM a\nCOPY scripts/ /app/\n' }, ''],
    ['copied without the slash', 'scripts/start.sh', { Dockerfile: 'COPY --chown=a:a scripts /app/scripts\n' }, ''],
    ['copied by pattern', 'scripts/start.sh', { Dockerfile: 'COPY scripts/*.sh /app/\n' }, ''],
    ['copied with a folder in it', 'scripts/a/b/start.sh', { Dockerfile: 'COPY scripts/a /app/\n' }, ''],
    ['installed by setup.py', 'scripts/tool.py', { 'setup.py': "setup(scripts=['scripts/tool.py'])" }, ''],
    ['a command of the npm package', 'scripts/tool.js', { 'package.json': '{"bin":{"t":"./scripts/tool.js"}}' }, "require('fs')"],
    ['run when the npm package is installed', 'scripts/get.js', { 'package.json': '{"scripts":{"postinstall":"node scripts/get.js"}}' }, "require('fs')"],
    ['published in the npm package', 'scripts/get.js', { 'package.json': '{"files":["dist","scripts"]}' }, "require('fs')"],
    ['of a package, copied from the root', 'packages/a/scripts/start.sh', { 'packages/a/package.json': '{}', Dockerfile: 'COPY packages/a/scripts /app/\n' }, ''],
  ])('product: %s', (_, f, others, text) => expect(areaOf(f, others as Record<string, string>, text)).toBeUndefined());

  it.each([
    ['another script is in the image', { Dockerfile: 'COPY scripts/start.sh /app/\n' }],
    ['the whole project is in the image', { Dockerfile: 'COPY . .\n' }],
    ['only a comment names it', { Dockerfile: '# see scripts/run.sh\nFROM a\n' }],
    ['the build runs it', { 'package.json': '{"scripts":{"lint":"scripts/run.sh"}}' }],
    ['the project declares commands', { 'pyproject.toml': '[project.scripts]\nt = "app:main"\n' }],
  ])('still a helper script: %s', (_, others) => expect(areaOf('scripts/run.sh', others as Record<string, string>)).toBe('helper-script'));

  it('judges only the path below the scan root', () => {
    const root = project({ 'tests/app/package.json': '{}', 'tests/app/a.ts': '' });
    expect(new FileAreas(join(root, 'tests/app')).of(join(root, 'tests/app/a.ts'))).toBeUndefined();
    expect(new FileAreas(join(root, 'tests')).of(join(root, 'tests'))).toBeUndefined();
  });
});

describe('scan', () => {
  const HOLE = "import express from 'express';\nimport { exec } from 'child_process';\nconst app = express();\napp.get('/', (req, res) => { exec('ls ' + req.query.a); });\n";
  const KEY = '#!/bin/bash\ndocker run -e PASSWORD=linden-tree-17 db\nPASSWORD="linden-tree-17"\n';
  let root: string;
  interface Finding { type: string; severity: string; category: string; area?: string; original_severity?: string }
  interface Report { results: Array<{ file: string; vulnerabilities: Finding[] }>; cross_file_taint_paths: Array<Finding & { sink: { file: string } }>; summary: Record<string, number> }
  const scan = (args: string[] = [], path = root) => {
    const r = cognium(['scan', path, '-f', 'json', ...args]);
    const report = JSON.parse(r.stdout) as Report;
    const of = (f: string) => report.results.filter(x => relative(root, x.file) === f).flatMap(x => x.vulnerabilities);
    return { ...r, report, of };
  };
  const command = (list: Finding[]) => list.find(v => v.type === 'command_injection');

  beforeAll(() => {
    root = project({ 'package.json': '{"type":"module"}', 'src/app.ts': HOLE, 'test/app.ts': HOLE, 'test/db.sh': KEY });
  });

  it('keeps every finding, and marks those in a test as low', () => {
    const { of, report, code } = scan();
    expect(command(of('src/app.ts'))).toMatchObject({ severity: 'critical' });
    expect(command(of('src/app.ts'))).not.toHaveProperty('area');
    expect(command(of('test/app.ts'))).toMatchObject({ severity: 'low', original_severity: 'critical', area: 'test' });
    const count = (r: Report) => r.results.reduce((n, x) => n + x.vulnerabilities.length, 0);
    expect(count(report)).toBe(count(scan(['--single-list']).report));
    expect(report.summary.outsideProduct).toBe(of('test/app.ts').length + of('test/db.sh').length);
    expect(code).toBe(1);
  });
  it('a key in a test keeps its severity', () => {
    const key = scan(['--severity', 'high']).of('test/db.sh').find(v => v.type.startsWith('hardcoded'));
    expect(key).toMatchObject({ area: 'test' });
    expect(key).not.toHaveProperty('original_severity');
  });
  it('--single-list reports them as before', () => {
    const { of, report } = scan(['--single-list']);
    expect(command(of('test/app.ts'))).toMatchObject({ severity: 'critical' });
    expect(command(of('test/app.ts'))).not.toHaveProperty('area');
    expect(report.summary.outsideProduct).toBe(0);
  });
  it.each(['high', 'critical,high'])('--severity %s leaves them out and says how many', level => {
    const { of, stderr, report } = scan(['--severity', level]);
    expect(command(of('src/app.ts'))).toBeDefined();
    expect(command(of('test/app.ts'))).toBeUndefined();
    expect(report.summary.outsideProductHidden).toBeGreaterThan(0);
    expect(stderr).toContain(`${report.summary.outsideProductHidden} finding(s) in tests`);
  });
  it('the count leaves out findings another filter takes away', () => {
    expect(scan(['--severity', 'high', '--exclude-cwe', 'CWE-78,CWE-306,CWE-862,CWE-352']).report.summary.outsideProductHidden).toBe(0);
  });
  it('a high finding only in a test no longer stops a build that asks for high', () => {
    const only = project({ 'package.json': '{}', 'src/a.ts': 'export const a = 1;\n', 'test/app.ts': HOLE });
    expect(cognium(['scan', only, '--severity', 'high', '-q']).code).toBe(0);
    expect(cognium(['scan', only, '--severity', 'high', '-q', '--single-list']).code).toBe(1);
    expect(cognium(['scan', only, '-q']).code).toBe(1);
  });
  it('a file named on the command line is judged like the product', () => {
    expect(command(scan([], join(root, 'test/app.ts')).of('test/app.ts'))).toMatchObject({ severity: 'critical' });
  });
  it('the text report lists them last under their own heading', () => {
    const { stdout } = cognium(['scan', root]);
    const heading = stdout.indexOf('Tests, helper scripts and development settings (');
    expect(stdout.indexOf(join('src', 'app.ts'))).toBeLessThan(heading);
    expect(stdout.indexOf(join('test', 'app.ts'))).toBeGreaterThan(heading);
    expect(stdout.indexOf(join('test', 'app.ts'), 0)).toBeGreaterThan(-1);
    expect(cognium(['scan', root, '--single-list']).stdout).not.toContain('Tests, helper scripts');
  });
  it('SARIF: a note with its area, and the rule keeps its own severity', () => {
    const only = project({ 'package.json': '{}', 'test/app.ts': HOLE });
    const run = JSON.parse(cognium(['scan', only, '-f', 'sarif', '-q']).stdout).runs[0];
    const result = run.results.find((r: { ruleId: string }) => r.ruleId === 'command_injection');
    expect(result).toMatchObject({ level: 'note', properties: { area: 'test', severity: 'low', originalSeverity: 'critical' } });
    const rule = run.tool.driver.rules.find((r: { id: string }) => r.id === 'command_injection');
    expect(rule).toMatchObject({ defaultConfiguration: { level: 'error' }, properties: { 'security-severity': '9.0' } });
  });

  describe('a flow over two files', () => {
    const ENTRY = "import express from 'express';\nimport { run } from '../lib/run.js';\nconst app = express();\napp.get('/', (req, res) => { run(req.query.a); });\n";
    const RUN = "import { exec } from 'child_process';\nexport function run(a) { exec('ls ' + a); }\n";
    const paths = (entry: string, helper: string) => {
      const from = relative(dirname(entry), helper).replace(/\\/g, '/');
      const dir = project({ 'package.json': '{"type":"module"}', [entry]: ENTRY.replace('../lib/run.js', from.startsWith('.') ? from : `./${from}`), [helper]: RUN });
      const report = JSON.parse(cognium(['scan', dir, '-f', 'json', '-q']).stdout) as Report;
      return [...report.cross_file_taint_paths, ...report.results.flatMap(r => r.vulnerabilities).filter(v => v.type === 'command_injection')];
    };
    it('inside the tests is low', () => {
      const found = paths('test/app.js', 'test/run.js');
      expect(found.length).toBeGreaterThan(0);
      for (const f of found) expect(f).toMatchObject({ area: 'test', severity: 'low', original_severity: 'critical' });
    });
    it('from the product into a file in the tests keeps its severity', () => {
      const found = paths('src/app.js', 'test/run.js');
      expect(found.length).toBeGreaterThan(0);
      expect(found.some(f => !f.area)).toBe(true);
    });
  });
});
