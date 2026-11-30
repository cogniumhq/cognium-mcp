/**
 * 1.1.0: `find_dead_code` / `removal_reach` read Java registering files
 * (`web.xml`, `plugin.xml`, `META-INF/MANIFEST.MF`, `OSGI-INF/*.xml`) the way
 * the `cognium` CLI always has, so both give one answer for a Java tree; and
 * the CLI's `--bound-registrations` / `--exported-packages` are host options
 * on the handler (not tool inputs: the tool list is unchanged).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { dirname, join } from 'path';
import { findDeadCodeInputShape, makeFindDeadCodeHandler, removalReachInputShape } from '../src/tools/graph-facts.js';

type Fact = { qualified_name: string; verdict: string };
const body = (r: { content: Array<{ text: string }>; isError?: boolean }) => {
  expect(r.isError, r.content[0]?.text).toBeFalsy();
  return JSON.parse(r.content[0].text) as { facts: Fact[]; entrySet: { entries: unknown[] } };
};

let root: string;
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'gf-reg-'));
  const files: Record<string, string> = {
    'src/main/java/app/HelloServlet.java':
      'package app;\npublic class HelloServlet {\n  public void doGet() { new Helper().help(); }\n}\n',
    'src/main/java/app/Helper.java': 'package app;\npublic class Helper {\n  public void help() {}\n}\n',
    'src/main/java/app/Orphan.java': 'package app;\npublic class Orphan {\n  public void nobody() {}\n}\n',
    'src/main/webapp/WEB-INF/web.xml':
      '<web-app><servlet><servlet-name>h</servlet-name><servlet-class>app.HelloServlet</servlet-class></servlet></web-app>\n',
  };
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe('graph tools read Java registering files', () => {
  it('a web.xml servlet-class is an entry, so the class it registers is live', async () => {
    const b = body(await makeFindDeadCodeHandler()({ project_root: root, language: 'java' }));
    const verdict = (name: string) => b.facts.find((f) => f.qualified_name === name)?.verdict;
    expect(b.entrySet.entries).toEqual([
      expect.objectContaining({ kind: 'route', certainty: 'declared', file: 'src/main/webapp/WEB-INF/web.xml' }),
    ]);
    expect(verdict('app:HelloServlet')).toBe('live');
    expect(verdict('app:Orphan.nobody')).toBe('dead');
  });

  it('without the registering file there is no entry (the 1.0 answer)', async () => {
    const bare = mkdtempSync(join(tmpdir(), 'gf-bare-'));
    try {
      for (const f of ['HelloServlet', 'Helper', 'Orphan']) {
        const p = join(bare, 'src/main/java/app', `${f}.java`);
        mkdirSync(dirname(p), { recursive: true });
        writeFileSync(p, `package app;\npublic class ${f} {}\n`);
      }
      const b = body(await makeFindDeadCodeHandler()({ project_root: bare, language: 'java' }));
      expect(b.entrySet.entries).toEqual([]);
    } finally {
      rmSync(bare, { recursive: true, force: true });
    }
  });

  it('host options are not tool inputs', () => {
    for (const shape of [findDeadCodeInputShape, removalReachInputShape]) {
      expect(Object.keys(shape)).not.toContain('bound_registrations');
      expect(Object.keys(shape)).not.toContain('exported_packages');
    }
  });

  it('exportedPackages is refused for a tree that is not Java', async () => {
    const ts = mkdtempSync(join(tmpdir(), 'gf-ts-'));
    try {
      writeFileSync(join(ts, 'a.ts'), 'export function a() {}\n');
      const r = await makeFindDeadCodeHandler({ exportedPackages: true })({ project_root: ts });
      expect(r.isError).toBe(true);
      expect(r.content[0].text).toMatch(/Java trees only/);
    } finally {
      rmSync(ts, { recursive: true, force: true });
    }
  });

  it('boundRegistrations and exportedPackages run on a Java tree', async () => {
    const r = await makeFindDeadCodeHandler({ boundRegistrations: true, exportedPackages: true })({ project_root: root });
    expect(r.isError).toBeFalsy();
  });
});
