/**
 * Java Servlet handlers as entry points (issue #74).
 *
 * BenchmarkJava's 2,740 `@WebServlet` classes came back as zero entry points
 * from `list_entry_points` and `attack_surface_summary` on circle-ir 4.23.0.
 * circle-ir counts them since cognium-dev #1538 (merged 2026-12-02), which the
 * circle-ir 4.28.0 this package pins contains.
 *
 * The fixture `fixtures/servlet-entry-points` has three servlets:
 *   - `AlphaServlet`: `@WebServlet("/a")` (javax) with `doGet`;
 *   - `BetaServlet`: `@WebServlet(urlPatterns = {"/b", "/c"})` (jakarta)
 *     with `doPost`;
 *   - `GammaServlet`: extends `HttpServlet`, no annotation, mapped to `/g`
 *     in `src/main/webapp/WEB-INF/web.xml`.
 *
 * What is pinned here:
 *   - the scan's `runtime_registrations` (`entryPoints[]` and the
 *     attack-surface totals) have one `servlet` `http_route` per annotated
 *     handler and URL pattern: GET /a, POST /b, POST /c;
 *   - the scan does not read `web.xml`, so `GammaServlet` is not among them
 *     (the engine documents that a class with no annotation contributes
 *     nothing there);
 *   - the entry-point index (`index.entries[]`) has every servlet, the
 *     web.xml one included: its `doGet` as a route with no path, and the
 *     `web.xml` `servlet-class` as `ANY /g`.
 */

import { describe, it, expect, beforeAll, vi } from 'vitest';
import { resolve } from 'node:path';
import { makeScanHandler } from '../src/tools/scan.js';
import { makeListEntryPointsHandler } from '../src/tools/list-entry-points.js';
import { makeAttackSurfaceSummaryHandler } from '../src/tools/attack-surface-summary.js';
import { ProjectCache } from '../src/cache.js';
import { floorEnablement } from '../src/enablement.js';
import type { ToolContext } from '../src/tools/types.js';

vi.setConfig({ testTimeout: 30_000 });

const root = resolve(__dirname, 'fixtures', 'servlet-entry-points');

type Result = { content: Array<{ text: string }>; isError?: boolean };

function parse(r: Result) {
  expect(r.isError, r.content[0]?.text).toBeFalsy();
  return JSON.parse(r.content[0].text) as Record<string, any>;
}

describe('Java servlets as entry points (#74)', () => {
  const ctx: ToolContext = { cache: new ProjectCache(2), enablement: floorEnablement() };
  let list: Record<string, any>;
  let surface: Record<string, any>;

  beforeAll(async () => {
    const scan = parse(await makeScanHandler(ctx)({ path: root }) as Result);
    expect(scan.fileCount).toBe(3);
    list = parse(await makeListEntryPointsHandler(ctx)({ project_root: root, language: 'java' }) as Result);
    surface = parse(await makeAttackSurfaceSummaryHandler(ctx)({ project_root: root }) as Result);
  });

  it('list_entry_points has one servlet route per annotated handler and URL pattern', () => {
    const routes = list.entryPoints.map((e: any) => ({
      file: e.file.slice(root.length + 1),
      receiver: e.registrar.receiver,
      method: e.method,
      verb: e.registrar.method,
      route: e.route,
    }));
    expect(routes).toEqual([
      { file: 'src/main/java/app/AlphaServlet.java', receiver: 'AlphaServlet', method: 'doGet', verb: 'get', route: '/a' },
      { file: 'src/main/java/app/BetaServlet.java', receiver: 'BetaServlet', method: 'doPost', verb: 'post', route: '/b' },
      { file: 'src/main/java/app/BetaServlet.java', receiver: 'BetaServlet', method: 'doPost', verb: 'post', route: '/c' },
    ]);
    for (const e of list.entryPoints) {
      expect(e).toMatchObject({ language: 'java', kind: 'http_route', framework: 'servlet' });
    }
    expect(list.totalEntryPoints).toBe(3);
    expect(list.byFramework).toEqual({ servlet: 3 });
    expect(list.byLanguage).toEqual({ java: 3 });
    expect(list.byKind).toEqual({ http_route: 3 });
  });

  it('list_entry_points\' scan routes leave out the servlet mapped only in web.xml', () => {
    expect(list.entryPoints.some((e: any) => e.file.endsWith('GammaServlet.java'))).toBe(false);
  });

  it('the entry-point index has every servlet, the web.xml mapping included', () => {
    expect(list.indexUnavailable).toBeUndefined();
    const entries = list.index.entries.map((e: any) => `${e.file} ${e.route.method} ${e.route.path ?? '-'}`);
    expect(entries.sort()).toEqual([
      'src/main/java/app/AlphaServlet.java GET /a',
      'src/main/java/app/BetaServlet.java POST /b',
      'src/main/java/app/BetaServlet.java POST /c',
      'src/main/java/app/GammaServlet.java GET -',
      'src/main/webapp/WEB-INF/web.xml ANY /g',
    ]);
    for (const e of list.index.entries) {
      expect(e).toMatchObject({ kind: 'route', certainty: 'declared', framework: 'servlet' });
    }
    expect(list.index.summary).toEqual({ route: 5 });
  });

  it('attack_surface_summary counts the same servlet routes', () => {
    expect(surface.totals.files).toBe(3);
    expect(surface.totals.entryPoints).toBe(3);
    expect(surface.entryPoints).toEqual({
      byFramework: { servlet: 3 },
      byLanguage: { java: 3 },
      byKind: { http_route: 3 },
    });
  });
});
