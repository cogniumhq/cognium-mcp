/**
 * `callers` and `callees` (5.1, one-CLI OC7): who calls a method, and what a
 * method calls, as the MCP tools `find_callers` / `find_callees` answer it.
 * `-f json` prints the tool's JSON text unchanged; text is a reading of the
 * same answer. Every answer carries its tier (`exact` · `polymorphic` ·
 * `inferred`), every non-answer its reason, and the scope says what was
 * searched, so a short list can be told from a complete one.
 *
 * The answers are facts, so the commands exit 0 whatever they find; a bad
 * request (no symbol, both a symbol and a site, a missing directory) exits 2.
 */
import type { Command } from 'commander';
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { EXIT } from '../exit-codes.js';
import { UsageError } from '../engine/utils/options.js';
import { termSafe } from '../engine/utils/term-safe.js';
import { parseLimit, toolAnswer } from '../one-answer.js';

const LANGUAGES = ['java', 'javascript', 'typescript', 'python', 'go', 'rust', 'bash', 'html'] as const;
const TIERS = ['exact', 'polymorphic', 'inferred'] as const;
const LANGUAGE_ALIASES: Record<string, (typeof LANGUAGES)[number]> = {
  java: 'java', js: 'javascript', javascript: 'javascript', ts: 'typescript', typescript: 'typescript',
  py: 'python', python: 'python', go: 'go', golang: 'go', rust: 'rust', rs: 'rust', bash: 'bash', sh: 'bash', html: 'html',
};

export interface NavigationOpts {
  symbol?: string;
  site?: string;
  language?: string;
  tiers?: string;
  limit?: string;
  format?: string;
  output?: string;
}

/** `--site <file>:<line>:<method>`, read from the right so a file name may hold a colon. */
export function parseSite(raw: string): { file: string; line: number; method_name: string } {
  const m = /^(.+):([1-9][0-9]*):([^:]+)$/.exec(raw.trim());
  if (!m) throw new UsageError(`--site expects <file>:<line>:<method>, got '${raw}'`);
  return { file: m[1], line: Number(m[2]), method_name: m[3] };
}

/** The tool's arguments for a `callers` / `callees` command line. */
export function navigationArgs(path: string | undefined, o: NavigationOpts): Record<string, unknown> {
  if (!o.symbol && !o.site) throw new UsageError('give --symbol <fully.qualified.Name> or --site <file>:<line>:<method>');
  if (o.symbol && o.site) throw new UsageError('give --symbol or --site, not both');
  const args: Record<string, unknown> = { project_root: resolve(path ?? '.') };
  if (o.symbol) args.symbol = o.symbol;
  if (o.site) args.site = parseSite(o.site);
  if (o.language !== undefined) {
    const lang = LANGUAGE_ALIASES[o.language.trim().toLowerCase()];
    if (!lang) throw new UsageError(`unsupported --language '${o.language}' (expected ${LANGUAGES.join('|')})`);
    args.language = lang;
  }
  if (o.tiers !== undefined) {
    const tiers = [...new Set(o.tiers.split(',').map((t) => t.trim().toLowerCase()).filter(Boolean))];
    const bad = tiers.find((t) => !(TIERS as readonly string[]).includes(t));
    if (tiers.length === 0 || bad) throw new UsageError(`--tiers expects a list of ${TIERS.join(',')}${bad ? `, got '${bad}'` : ''}`);
    args.tiers = tiers;
  }
  const limit = parseLimit(o.limit);
  if (limit !== undefined) {
    if (limit > 1000) throw new UsageError('--limit is at most 1000 for callers and callees');
    args.limit = limit;
  }
  return args;
}

interface Site { file: string; line: number; col?: number; inMethod?: string | null }
interface Answer { target: string; tier: string; methodName: string; candidates?: string[]; site: Site }
interface Unresolved { site: Site; reason: string; methodName?: string }

/** Text: the tiered answers, the unresolved sites by reason, the scope and the next step. */
export function navigationText(kind: 'callers' | 'callees', s: Record<string, unknown>): string {
  const answers = (s.answers as Answer[] | undefined) ?? [];
  const unresolved = (s.unresolved as Unresolved[] | undefined) ?? [];
  const query = s.query as { symbol?: string; site?: Site & { method_name?: string } } | undefined;
  const subject = (s.resolvedSymbol as string | undefined) ?? query?.symbol ?? (query?.site ? `${query.site.file}:${query.site.line}` : '?');
  const scope = s.scope as { searched?: { files?: number; languages?: string[] } } | undefined;
  const lines = [`${kind === 'callers' ? 'Callers of' : 'Callees of'} ${termSafe(String(subject))} — ${answers.length} answer(s), ${unresolved.length} unresolved`];
  for (const a of answers) {
    const where = `${termSafe(a.site.file)}:${a.site.line}`;
    // A caller is the method holding the site; a callee is the site's target.
    const what = kind === 'callers' ? `${termSafe(a.site.inMethod ?? '?')} → ${termSafe(a.target)}` : termSafe(a.target);
    lines.push(`  ${a.tier.padEnd(11)} ${where}  ${what}${a.candidates && a.candidates.length > 1 ? `  (${a.candidates.length} candidates)` : ''}`);
  }
  if (unresolved.length > 0) {
    const by: Record<string, number> = {};
    for (const u of unresolved) by[u.reason] = (by[u.reason] ?? 0) + 1;
    lines.push(`  unresolved: ${Object.entries(by).map(([r, n]) => `${n} ${r}`).join(', ')}`);
  }
  const truncated = s.truncated as { returned: number; total: number } | undefined;
  if (truncated) lines.push(`  truncated: ${truncated.returned} of ${truncated.total} (raise --limit)`);
  if (scope?.searched) lines.push(`  searched ${scope.searched.files ?? 0} file(s) (${(scope.searched.languages ?? []).join(', ')})`);
  if (typeof s.note === 'string') lines.push(`  note: ${termSafe(s.note)}`);
  if (typeof s.nextStep === 'string') lines.push(`  next: ${termSafe(s.nextStep)}`);
  return lines.join('\n');
}

function register(program: Command, kind: 'callers' | 'callees'): void {
  const tool = kind === 'callers' ? 'find_callers' : 'find_callees';
  program
    .command(`${kind} [path]`)
    .description(
      kind === 'callers'
        ? 'who calls a method, each answer with its tier (same answer as MCP find_callers)'
        : 'what a method calls, each answer with its tier (same answer as MCP find_callees)',
    )
    .option('--symbol <name>', 'fully-qualified name, e.g. com.acme.User.equals (a constructor is com.acme.User.<init>)')
    .option('--site <file:line:method>', 'a call site instead of a name: path relative to <path>, 1-based line, the method as written')
    .option('-l, --language <lang>', `only this language (${LANGUAGES.join('|')})`)
    .option('--tiers <list>', 'only these tiers (exact,polymorphic,inferred) [default: all]')
    .option('--limit <n>', 'most answers listed, at most 1000 [default: 200, the tool\'s]')
    .option('-f, --format <format>', 'text|json', 'text')
    .option('-o, --output <file>', 'write to a file instead of stdout')
    .option('--log-level <level>', 'circle-ir logger level (silent|trace|debug|info|warn|error|fatal) [default: silent, or COGNIUM_LOG_LEVEL]')
    .action(async (path: string | undefined, o: NavigationOpts) => {
      try {
        if (o.format !== 'text' && o.format !== 'json') throw new UsageError(`unknown format '${o.format}' (expected text|json)`);
        const r = await toolAnswer(tool, navigationArgs(path, o));
        const body = o.format === 'json' ? r.text : navigationText(kind, r.structured);
        if (o.output) {
          writeFileSync(o.output, body + '\n');
          process.stderr.write(`Wrote ${o.output}\n`);
        } else {
          process.stdout.write(body + '\n');
        }
        process.exitCode = EXIT.ok;
      } catch (err) {
        if ((err as Error).name !== 'UsageError') throw err;
        process.stderr.write(`cognium ${kind}: ${(err as Error).message}\n`);
        process.exitCode = EXIT.usage;
      }
    });
}

export function registerNavigationCommands(program: Command): void {
  register(program, 'callers');
  register(program, 'callees');
}
