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
    'src/test/java/a/B.java', 'src/integrationTest/java/a/B.java', 'App.Tests/Bar.cs', 'App.UnitTests/Bar.cs',
    'src/a.test.ts', 'src/a.spec.mjs', 'conftest.py', 'pkg/a_test.go',
    'a/FooTest.java', 'a/FooTests.cs', 'a/FooIT.java', 'spec/models/a.rb', 'app/a_spec.rb',
  ])('a test: %s', f => expect(areaOf(f)).toBe('test'));

  it.each([
    'src/main/java/org/x/test/Runner.java', 'src/main/java/org/x/LoadTest.java', 'src/main/java/org/x/tests/A.java',
    'app/latest_news.py', 'app/contest.py', 'app/testing.py', 'src/latest.ts', 'a/Audit.java', 'a/AUDIT.java', 'a/SPLIT.java', 'a/Latest.java', 'a/Contest.cs',
    'app/spec/openapi.py', 'src/attest/a.ts', 'src/settings/base.py', 'src/settings/local.py', 'src/config/index.ts', 'src/config/production.ts', 'src/dev/index.ts',
  ])('product: %s', f => expect(areaOf(f)).toBeUndefined());

  it('src/it holds tests only beside a Maven or Gradle build', () => {
    expect(areaOf('src/it/java/a/B.java', { 'pom.xml': '' })).toBe('test');
    expect(areaOf('src/it/contact.js')).toBeUndefined();
  });

  it.each([
    ['a Next.js route', 'src/app/api/test/route.ts', {}],
    ['a helper beside a Next.js route', 'src/app/api/test/lib/run.ts', { 'src/app/api/test/route.ts': '' }],
    ['a Next.js page', 'app/test/[id]/page.tsx', {}],
    ['an API page', 'pages/api/test/index.ts', {}],
    ['a page of a package', 'apps/web/src/pages/tests/list.vue', { 'apps/web/package.json': '{}' }],
    ['a SvelteKit route', 'src/routes/test/+server.ts', {}],
    ['end-to-end encryption', 'src/e2e/keys.ts', {}],
    ['a controller of an exam application', 'src/modules/tests/tests.controller.ts', {}],
    ['a page of an exam application', 'src/handlers/tests.rs', {}],
    ['a model', 'app/models/test_result.py', {}],
    ['a command', 'src/commands/dev-server.ts', {}],
  ])('product: %s', (_, f, others) => expect(areaOf(f, others as Record<string, string>, 'class Result: pass\n')).toBeUndefined());

  it.each([
    ['app/test_views.py', 'def test_a():\n    pass\n'], ['app/views_test.py', 'class ViewTest(TestCase):\n    pass\n'], ['app/test_a.py', 'import pytest\n'],
    ['src/a_test.rs', '#[test]\nfn a() {}\n'], ['src/tests.rs', '#[tokio::test]\nasync fn a() {}\n'],
    ['e2e/a.ts', ''], ['src/app/util/test/a.ts', ''], ['src/app/api/__tests__/a.ts', ''], ['src/app/api/test/a.test.ts', ''], ['test/pages/test/a.ts', ''], ['app/api/tests/helpers.py', ''],
  ])('still a test: %s', (f, text) => expect(areaOf(f, {}, text)).toBe('test'));
  it('e2e of a package', () => expect(areaOf('packages/a/e2e/a.ts', { 'packages/a/package.json': '{}' })).toBe('test'));

  it.each(['app/settings/dev.py', 'config/development.js', 'app/settings_dev.py', 'webpack.dev.js'])(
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

  const NODE = "require('fs')";
  const image = (text: string, name = 'Dockerfile') => ({ [name]: `FROM a\nCOPY . .\n${text}\n` });
  const npm = (scripts: Record<string, string>) => ({ 'package.json': JSON.stringify({ scripts }) });
  it.each<[string, string, Record<string, string | null>, string?]>([
    ['started by compose', 'scripts/start.sh', { 'docker-compose.yml': 'services:\n  a:\n    command: ./scripts/start.sh\n' }],
    ['mounted by compose with its folder', 'scripts/init.sh', { 'compose.yaml': 'services:\n  a:\n    volumes: [./scripts:/docker-entrypoint-initdb.d]\n' }],
    ['a GitHub action', 'scripts/run.sh', { 'action.yml': 'runs:\n  steps:\n    - run: ${{ github.action_path }}/scripts/run.sh\n' }],
    ['a serverless function', 'scripts/handler.py', { 'serverless.yml': 'functions:\n  a:\n    handler: scripts/handler.main\n' }],
    ['run as a module', 'scripts/start.py', image('CMD python -m scripts.start')],
    ['run as a module, in a list', 'scripts/start.py', image('CMD ["python","-m","scripts.start"]')],
    ['the folder run as a module', 'scripts/__main__.py', image('CMD python -m scripts')],
    ['run in its folder', 'scripts/start.py', image('WORKDIR /app/scripts\nCMD ["python","start.py"]')],
    ['run after cd', 'scripts/start.sh', image('CMD cd scripts && ./start.sh')],
    ['an image two folders down', 'scripts/start.sh', image('CMD scripts/start.sh', 'docker/prod/Dockerfile')],
    ['an image in .docker', 'scripts/start.sh', image('CMD scripts/start.sh', '.docker/Dockerfile')],
    ['copied over several lines', 'scripts/start.sh', image('COPY a.txt \\\n  scripts/ \\\n  /app/')],
    ['npm start without the ending', 'scripts/server.js', npm({ start: 'node scripts/server' }), NODE],
    ['npm start:prod', 'scripts/server.js', npm({ 'start:prod': 'node scripts/server.js' }), NODE],
    ['npm prestart', 'scripts/server.js', npm({ prestart: 'node scripts/server.js' }), NODE],
    ['npm start through another entry', 'scripts/server.js', npm({ start: 'npm run serve', serve: 'node scripts/server.js' }), NODE],
    ['an entry the image runs', 'scripts/server.js', { ...npm({ serve: 'node scripts/server.js' }), ...image('CMD ["npm", "run", "serve"]') }, NODE],
    ['published with a slash', 'scripts/get.js', { 'package.json': '{"files":["/scripts"]}' }, NODE],
    ['imported by the product', 'scripts/util.js', { 'src/app.js': "import { run } from '../scripts/util.js';" }, NODE],
    ['its folder imported by the product', 'scripts/util/index.js', { 'src/app.js': "import { run } from '../scripts/util';" }, NODE],
    ['imported by the product in Python', 'scripts/util.py', { 'app/main.py': 'from scripts.util import run\n' }],
    ['imported from its package', 'scripts/util.py', { 'app/main.py': 'from scripts import a, util\n' }],
    ['started by the product', 'scripts/ping.sh', { 'app/main.py': 'subprocess.run(["scripts/ping.sh", h])\n' }],
    ['started by a name put together', 'scripts/ping.sh', { 'src/app.ts': 'exec(`scripts/${name}.sh`)\n' }],
    ['started from a joined path', 'scripts/ping.sh', { 'src/app.ts': "exec(join(root, 'scripts', name))\n" }],
    ['embedded in a Go program', 'scripts/ping.sh', { 'main.go': '//go:embed scripts/ping.sh\nvar ping string\n' }],
    ['named in one long line', 'scripts/ping.sh', { 'task.json': `{${'"a":1,'.repeat(3000)}"command":["scripts/ping.sh"]}` }],
    ['served', 'scripts/web.py', { Procfile: 'web: gunicorn scripts.web:app\n' }],
    ['a command of pyproject.toml', 'scripts/cli.py', { 'pyproject.toml': '[project.scripts]\nt = "scripts.cli:main"\n' }],
    ['a command of setup.py', 'scripts/cli.py', { 'setup.py': "setup(entry_points={'console_scripts':['t=scripts.cli:main']})" }],
    ['installed by make', 'scripts/start.sh', { Makefile: 'install:\n\tcp scripts/start.sh /usr/bin\n' }],
    ['installed by CMake', 'scripts/start.sh', { 'CMakeLists.txt': 'install(PROGRAMS scripts/start.sh DESTINATION bin)\n' }],
    ['started by code in a docs folder', 'scripts/start.sh', { 'src/docs/build.ts': "exec('scripts/start.sh')\n" }],
    ['run by a script of the image', 'scripts/migrate.sh', { ...image('CMD scripts/start.sh'), 'scripts/start.sh': './migrate.sh\n' }],
    ['required by a script of the image', 'scripts/lib/run.js', { ...image('CMD node scripts/start.js'), 'scripts/start.js': `${NODE}; require('./lib/run')` }, NODE],
    ['imported by a script of the image', 'scripts/lib.py', { ...image('CMD python scripts/start.py'), 'scripts/start.py': 'from . import lib\n' }],
    ['no package manifest', 'scripts/backup.sh', { 'package.json': null, '.git/HEAD': 'x' }],
  ])('product: %s', (_, f, others, text = '') => {
    const { 'package.json': manifest = '{}', ...rest } = others;
    const root = project({ ...(manifest === null ? {} : { 'package.json': manifest }), ...(rest as Record<string, string>), [f]: text });
    expect(new FileAreas(root).of(join(root, f))).toBeUndefined();
  });

  it.each([
    ['documentation names it', { 'README.md': 'Run scripts/run.sh\n', 'docs/a.html': '<code>scripts/run.sh</code>' }],
    ['CI runs it', { '.github/workflows/a.yml': 'run: scripts/run.sh\n', '.gitlab-ci.yml': 'script: scripts/run.sh\n' }],
    ['make runs it', { Makefile: 'lint:\n\tscripts/run.sh\n' }],
    ['the image builds with an npm entry', { ...npm({ build: 'scripts/run.sh' }), Dockerfile: 'FROM a\nRUN npm run build\n' }],
    ['npm start:dev runs it', npm({ 'start:dev': 'scripts/run.sh' })],
    ['a linter leaves the folder out', { 'pyproject.toml': '[tool.ruff]\nexclude = ["scripts"]\n[tool.ruff.lint.per-file-ignores]\n"scripts/*" = ["E"]\n' }],
    ['a comment in the product names it', { 'src/a.ts': '// Generated by scripts/run.sh\n', 'src/a.py': '# Generated by scripts/run.sh\n' }],
    ['a test runs it', { 'test/a.ts': "exec('scripts/run.sh')\n" }],
    ['another helper runs it', { 'scripts/all.sh': './run.sh\n' }],
    ['the scripts folder of another package is shipped', { 'src/a.ts': "const dir = 'web/static/scripts/';\n" }],
    ['the product reads the scripts of a manifest', { 'src/a.ts': "if (key === 'scripts') { a(); }\n" }],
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

  it('SARIF: a password of medium severity in a test stays a warning', () => {
    const only = project({ 'package.json': '{}', 'test/db.sh': KEY });
    const { results } = JSON.parse(cognium(['scan', only, '-f', 'sarif', '-q']).stdout).runs[0];
    const kept = results.filter((r: { properties: Record<string, string> }) => r.properties.area && !r.properties.originalSeverity && r.properties.severity !== 'low');
    expect(kept.length).toBeGreaterThan(0);
    for (const r of kept) expect(r.level).toBe(r.properties.severity === 'medium' ? 'warning' : 'error');
  });
  it('a hole in a Next.js route, in src/e2e and in a script compose starts stays critical', () => {
    const real = project({
      'package.json': '{"type":"module"}', 'src/e2e/app.ts': HOLE, 'scripts/server.ts': HOLE,
      'src/app/api/test/route.ts': "import { exec } from 'child_process';\nexport async function POST(req: Request) { const b = await req.json(); exec('ping ' + b.host); }\n",
      'docker-compose.yml': 'services:\n  a:\n    command: node scripts/server.ts\n',
    });
    const r = cognium(['scan', real, '--severity', 'high', '-f', 'json']);
    expect(r.code).toBe(1);
    for (const f of ['src/e2e/app.ts', 'scripts/server.ts', 'src/app/api/test/route.ts']) {
      const found = (JSON.parse(r.stdout) as Report).results.filter(x => relative(real, x.file) === f).flatMap(x => x.vulnerabilities);
      expect(command(found), f).toMatchObject({ severity: 'critical' });
    }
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
