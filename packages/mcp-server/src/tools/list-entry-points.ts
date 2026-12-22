/**
 * `list_entry_points` tool — enumerate attacker-reachable entry points.
 *
 * Two sources, side by side:
 *
 * - `entryPoints[]`: the handlers circle-ir's scan registers
 *   (`runtime_registrations`), grouped by framework — unchanged since 0.4.
 * - `index`: the engine's entry-point index (`entry-index@0.1`), the one
 *   `find_dead_code` / `removal_reach` start from and `cognium entries`
 *   prints, with `scheme` and `entryIndexDigest` at the top level (C4 §11).
 *
 * The index is a separate object, not merged into `entryPoints[]`: the two
 * lists cover different things (the index has exports, mains, tests and
 * one entry per mount chain; the scan has middleware and Rust, Bash and
 * HTML), `entryPoints[].route` is already a string, and the index answers
 * per graph family where the scan answers per file. Where a scan route and
 * an index route are the same registration (same file, same registration
 * line, same HTTP method), the scan entry gains the index's `decl` and
 * `certainty`, so a reader can follow one into the other.
 */

import { z } from 'zod';
import { resolve } from 'path';
import type { ToolContext, ToolResult } from './types.js';
import { textResult, READ_ONLY_ANNOTATIONS } from './types.js';
import { listEntryPointsOutputShape } from './output-shapes.js';
import { truncateArray, MAX_ENTRY_POINTS } from '../util/serialize.js';
import { entryIndex, type IndexEntry } from './graph-facts.js';

export const listEntryPointsInputShape = {
  project_root: z.string().describe('Absolute path to the project root.'),
  language: z.enum(['java', 'javascript', 'typescript', 'python', 'go', 'rust', 'bash', 'html'])
    .optional()
    .describe('Restrict to a single language.'),
} as const;

export const listEntryPointsConfig = {
  title: 'List attacker-reachable entry points',
  description:
    'Enumerate all entry-point methods (HTTP route handlers, middlewares, event listeners, cron/queue ' +
    'consumers) grouped by framework and language. Sourced from circle-ir `runtime_registrations` — the ' +
    'call-graph edges that framework registration establishes but the raw AST does not surface. Answers ' +
    '"what is the attack surface of this codebase?"\n\n' +
    'Also returns the engine\'s entry-point index (`entry-index@0.1`) for Java, TypeScript / JavaScript, Python ' +
    'and Go: `index.entries[]`, each keyed by its stable declaration id (`decl`, `ids@0.1`) with `kind` (route, ' +
    'listener, scheduled, main, export, bean, reflection, lifecycle, test, osgi-ds, extension-point), ' +
    '`certainty` (declared, conventional, inferred), `route { method, path }` and `mounts` for routes, `guards`, ' +
    'place and evidence (the first 500; `index.truncated` says when more exist); with `scheme` and `entryIndexDigest` (the digest `find_dead_code` reports) at the top. ' +
    'A scan entry that is the same route registration carries the index\'s `decl` and `certainty`. When the ' +
    'index cannot be built (another language, a tree with several families and no `language`, a tree too large), ' +
    '`indexUnavailable` says why and the rest of the answer is unchanged.',
  inputSchema: listEntryPointsInputShape,
  outputSchema: listEntryPointsOutputShape,
  annotations: READ_ONLY_ANNOTATIONS,
} as const;

export function makeListEntryPointsHandler(ctx: ToolContext) {
  return async (args: {
    project_root: string;
    language?: 'java' | 'javascript' | 'typescript' | 'python' | 'go' | 'rust' | 'bash' | 'html';
  }): Promise<ToolResult> => {
    const root = resolve(args.project_root);
    const { analysis, cacheHit } = await ctx.cache.getOrCompute(root, {});

    const entryPoints: Array<Record<string, unknown>> = [];
    for (const fa of analysis.files) {
      if (args.language && fa.analysis.meta.language !== args.language) continue;
      for (const reg of fa.analysis.runtime_registrations ?? []) {
        entryPoints.push({
          file: fa.file,
          language: fa.analysis.meta.language,
          kind: reg.kind,
          framework: reg.framework,
          method: reg.handler.name,
          handlerLine: reg.handler.line,
          registrar: {
            method: reg.registrar.method,
            receiver: reg.registrar.receiver,
            line: reg.registrar.line,
          },
          route: reg.path,
        });
      }
    }

    const byFramework = countBy(entryPoints, e => String(e.framework ?? 'unknown'));
    const byLanguage = countBy(entryPoints, e => String(e.language ?? 'unknown'));
    const byKind = countBy(entryPoints, e => String(e.kind ?? 'unknown'));

    const built = await entryIndex(root, { language: args.language });
    if (!('error' in built)) joinIndex(entryPoints, built.all, root);

    const { items, truncated, totalCount } = truncateArray(entryPoints, MAX_ENTRY_POINTS);

    return textResult({
      projectRoot: root,
      cacheHit,
      totalEntryPoints: totalCount,
      truncated,
      byFramework,
      byLanguage,
      byKind,
      entryPoints: items,
      ...('error' in built
        ? { indexUnavailable: built.error }
        : { scheme: built.scheme, entryIndexDigest: built.entryIndexDigest, index: built.index }),
    });
  };
}

/**
 * Give each scan route the index's `decl` and `certainty` when the index has
 * the same registration: same file, an index route on the registrar's line,
 * and the same HTTP method. A registration the index lists once per mount
 * chain names one declaration; if the matches disagree, nothing is added.
 */
function joinIndex(entryPoints: Array<Record<string, unknown>>, index: readonly IndexEntry[], root: string): void {
  const byPlace = new Map<string, IndexEntry[]>();
  for (const e of index) {
    if (e.kind !== 'route' || !e.method) continue;
    const key = `${resolve(root, e.file)}\u0000${e.line}\u0000${e.method.toUpperCase()}`;
    byPlace.set(key, [...(byPlace.get(key) ?? []), e]);
  }
  for (const ep of entryPoints) {
    const registrar = ep.registrar as { method?: string; line?: number } | undefined;
    if (typeof ep.file !== 'string' || !registrar?.method || registrar.line === undefined) continue;
    const hits = byPlace.get(`${resolve(root, ep.file)}\u0000${registrar.line}\u0000${registrar.method.toUpperCase()}`);
    if (!hits) continue;
    const decls = new Set(hits.map(h => h.decl));
    const certainties = new Set(hits.map(h => h.certainty));
    if (decls.size !== 1 || certainties.size !== 1) continue;
    ep.decl = hits[0].decl;
    ep.certainty = hits[0].certainty;
  }
}

function countBy<T>(items: T[], key: (t: T) => string): Record<string, number> {
  const out: Record<string, number> = {};
  for (const i of items) {
    const k = key(i);
    out[k] = (out[k] ?? 0) + 1;
  }
  return out;
}
