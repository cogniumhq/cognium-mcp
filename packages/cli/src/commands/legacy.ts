/**
 * The base commands ported from cognium-dev 4.24.0: one command
 * per entry, declared over commander, run by the ported engine unchanged so
 * behaviour diffs against cognium-dev stay readable. Commander is the one
 * parser (contract §4.1): an unknown flag or command is a usage error.
 */
import type { Command } from 'commander';
import { runCommand } from '../engine/engine.js';
import { runPasses } from '../passes.js';

/** One option: commander flags, and the key the engine reads it under. */
interface Opt {
  readonly flags: string;
  readonly key: string;
  readonly help: string;
}

const LANGUAGE: Opt = { flags: '-l, --language <lang>', key: 'language', help: 'only files of this language (bash|csharp|go|html|java|javascript|typescript|python|rust|vue)' };
const OUTPUT: Opt = { flags: '-o, --output <file>', key: 'output', help: 'write to a file instead of stdout' };
const QUIET: Opt = { flags: '-q, --quiet', key: 'quiet', help: 'no progress output' };
const PROFILE: Opt = { flags: '-p, --profile <file>', key: 'profile', help: 'config file [default: cognium.config.json]' };
const EXCLUDE_TESTS: Opt = { flags: '--exclude-tests', key: 'exclude-tests', help: 'leave out test files and directories' };
const LOG_LEVEL: Opt = { flags: '--log-level <level>', key: 'log-level', help: 'circle-ir logger level (silent|trace|debug|info|warn|error|fatal) [default: silent, or COGNIUM_LOG_LEVEL]' };
const fmt = (values: string): Opt => ({ flags: '-f, --format <format>', key: 'format', help: `output format (${values})` });

interface Spec {
  readonly name: string;
  /** commander arguments, e.g. `<path>` or `[path]` */
  readonly args: string;
  readonly description: string;
  readonly opts: readonly Opt[];
  readonly aliases?: readonly string[];
  /** The engine's command name, when it differs. */
  readonly engine?: string;
}

const GRAPH_COMMON: readonly Opt[] = [LANGUAGE, fmt('text|json; deadcode and reach also sarif'), OUTPUT];
/** deadcode / reach / depcalls -f json print the MCP tool's answer; this is its `limit`. */
const LIMIT: Opt = { flags: '--limit <n>', key: 'limit', help: 'with -f json: most items per list, as the MCP tool\'s limit [default: all]' };

export const BASE_SPECS: readonly Spec[] = [
  {
    name: 'scan',
    args: '[path]',
    description: 'scan files or directories for security and quality findings (taint analysis)',
    opts: [
      LANGUAGE, fmt('text|json|sarif'), OUTPUT, QUIET,
      { flags: '-v, --verbose', key: 'verbose', help: 'detailed output' },
      { flags: '--threads <n>', key: 'threads', help: 'parallel analysis threads [default: 4]' },
      { flags: '--file-timeout-ms <n>', key: 'file-timeout-ms', help: 'skip a file whose analysis passes n ms [default: 0 = no limit]. --file-timeout-ms and --cross-file-budget-ms are wall-clock, so a scan with either one set can change between identical runs when the host is busy. Reproducible or CI-gated scans should leave both at 0.' },
      { flags: '--severity <level>', key: 'severity', help: 'one level = minimum; a list = exact match (low,medium,high,critical)' },
      { flags: '--category <cats>', key: 'category', help: 'security,hardening,reliability,performance,maintainability,architecture' },
      { flags: '--exclude-cwe <cwes>', key: 'exclude-cwe', help: 'CWEs to leave out, e.g. CWE-330,CWE-327' },
      { flags: '--disable-pass <passes>', key: 'disable-pass', help: 'passes to turn off' },
      EXCLUDE_TESTS,
      { flags: '--single-list', key: 'single-list', help: 'report findings in tests, helper scripts and development settings like the others: one list, own severities. By default a directory scan lists them last, as low; passwords and keys keep their severity' },
      { flags: '--settings-files', key: 'settings-files', help: 'also scan settings files (YAML, .env) for passwords, keys and unsafe settings, and read build files such as pom.xml. *.properties and *.plist are always read' },
      PROFILE,
      { flags: '--project-profile <p>', key: 'project-profile', help: 'force the project profile shape/env, e.g. library/production' },
      { flags: '--no-project-profile', key: 'no-project-profile', help: 'turn project-profile detection off' },
      { flags: '--project-profile-explain', key: 'project-profile-explain', help: 'print detected profiles and their reasons, then exit' },
      { flags: '--include-speculative', key: 'include-speculative', help: 'also report speculative rules (heuristic findings with known false-positive modes, such as Flask IDOR, CWE-639)' },
      { flags: '--cross-file-budget-ms <n>', key: 'cross-file-budget-ms', help: 'wall-time budget for the cross-file phase [default: 0 = unlimited]. --file-timeout-ms and --cross-file-budget-ms are wall-clock, so a scan with either one set can change between identical runs when the host is busy. Reproducible or CI-gated scans should leave both at 0.' },
      { flags: '--max-project-source-chars <n>', key: 'max-project-source-chars', help: 'cap the per-file phase by total source characters [default: scaled to the heap]' },
      { flags: '--fail-on-partial', key: 'fail-on-partial', help: 'exit 3 when a file was not analysed whole, or a limit cut the scan short, and nothing else failed the run' },
      { flags: '--allow-empty', key: 'allow-empty', help: 'nothing to scan exits 0 instead of 2' },
      { flags: '--llm', key: 'llm', help: 'model-backed scan, from the optional circle-ir-ai module (needs COGNIUM_ENDPOINT or a licence token)' },
      { flags: '--llm-verify', key: 'llm-verify', help: 'with --llm: exploitability verification' },
      LOG_LEVEL,
    ],
  },
  {
    name: 'metrics',
    args: '[path]',
    description: 'software quality metrics for files or directories',
    opts: [LANGUAGE, fmt('text|json'), OUTPUT, QUIET, { flags: '--category <cats>', key: 'category', help: 'complexity,size,coupling,inheritance,cohesion,documentation,duplication' }, EXCLUDE_TESTS, PROFILE, LOG_LEVEL],
  },
  {
    name: 'sbom',
    args: '[path]',
    description: 'a Software Bill of Materials from project manifests (CycloneDX 1.5 or SPDX 2.3)',
    opts: [
      fmt('cyclonedx|spdx'), OUTPUT,
      { flags: '--name <name>', key: 'name', help: 'project name in the document' },
      { flags: '--prod-only', key: 'prod-only', help: 'leave out dev and test dependencies' },
      { flags: '--deterministic', key: 'deterministic', help: 'no timestamp, serial number or namespace' },
      { flags: '--license-map <file>', key: 'license-map', help: 'JSON {"name@version"|"name": "<SPDX>"} for licences not in node_modules' },
      PROFILE, LOG_LEVEL,
    ],
  },
  {
    name: 'deadcode',
    args: '[path]',
    description: 'dead-code facts from the call graph and entry index (dead-code@0.1)',
    opts: [
      ...GRAPH_COMMON,
      { flags: '--root-kinds <kinds>', key: 'root-kinds', help: 'entry kinds that count as roots' },
      { flags: '--verdicts <list>', key: 'verdicts', help: 'facts to list (live,may-be-live,dead) [default: dead,may-be-live]' },
      { flags: '--bound-registrations', key: 'bound-registrations', help: 'narrow a Class.forName site to the types its result is cast to' },
      { flags: '--exported-packages', key: 'exported-packages', help: 'Java: MANIFEST.MF Export-Package types are export entries' },
      LIMIT,
      LOG_LEVEL,
    ],
  },
  {
    name: 'reach',
    args: '[path]',
    description: 'removal reach: what a change removes and what still reached it (removal-reach@0.1)',
    opts: [
      ...GRAPH_COMMON,
      { flags: '--base <ref|dir>', key: 'base', help: 'a git ref or a directory to compare against' },
      { flags: '--root-kinds <kinds>', key: 'root-kinds', help: 'entry kinds that count as roots' },
      { flags: '--bound-registrations', key: 'bound-registrations', help: 'narrow a Class.forName site to the types its result is cast to' },
      { flags: '--exported-packages', key: 'exported-packages', help: 'Java: MANIFEST.MF Export-Package types are export entries' },
      LIMIT,
      LOG_LEVEL,
    ],
  },
  {
    name: 'entries',
    args: '[path]',
    description: 'the entry-point index (routes, listeners, mains, exports, …)',
    opts: [
      ...GRAPH_COMMON,
      { flags: '--facts-arrow <dir>', key: 'facts-arrow', help: 'Java, TypeScript, JavaScript: also write the fact relations as Arrow IPC files into <dir>' },
      { flags: '--facts-scheme <scheme>', key: 'facts-scheme', help: 'facts@1 (Java only)|facts@2 [default: facts@2]' },
      { flags: '--exported-packages', key: 'exported-packages', help: 'Java: MANIFEST.MF Export-Package types are export entries' },
      LOG_LEVEL,
    ],
  },
  {
    name: 'depcalls',
    args: '[path]',
    description: 'Java: calls into one Maven artifact, covered or not by tests (dependency-calls@0.1)',
    opts: [
      ...GRAPH_COMMON,
      { flags: '--artifact <g:a[:v]>', key: 'artifact', help: 'the Maven artifact' },
      { flags: '--jar <file>', key: 'jar', help: 'the resolved jar to read packages from' },
      { flags: '--maven-repo <dir>', key: 'maven-repo', help: 'local Maven repository [default: $MAVEN_REPO_LOCAL, else ~/.m2/repository]' },
      LIMIT,
      LOG_LEVEL,
    ],
  },
  {
    name: 'recheck',
    args: '[path]',
    description: 're-check a code fix (cognium-recheck@0.4): gone / still-present / new-high / new-other / unknown',
    opts: [
      { flags: '--changed <files>', key: 'changed', help: 'the changed files (comma-separated, or @list.txt)' },
      { flags: '--changed-from <ref>', key: 'changed-from', help: 'derive the changed files and the baseline from git' },
      { flags: '--baseline <before.json>', key: 'baseline', help: 'the report from the tree before the change' },
      { flags: '--scope <files|closure>', key: 'scope', help: 'what to analyse [default: files; closure with --changed-from]' },
      { flags: '--expect-gone <keys>', key: 'expect-gone', help: 'keys the change is meant to fix' },
      { flags: '--renames <old=new,...>', key: 'renames', help: 'file renames between the baseline and the change' },
      OUTPUT, LOG_LEVEL,
    ],
  },
  {
    name: 'passes',
    args: '[category]',
    description: 'list the analysis passes (optionally one category)',
    opts: [{ flags: '--json', key: 'json', help: 'as JSON (needs circle-ir 4.25, the exported registry)' }, LOG_LEVEL],
    aliases: ['list-passes'],
    engine: 'list-passes',
  },
  {
    name: 'init',
    args: '',
    description: 'write a cognium.config.json in this directory',
    opts: [LOG_LEVEL],
  },
];

/** Commander's attribute name for a flag (`--file-timeout-ms` → `fileTimeoutMs`). */
function attrOf(flags: string): string {
  const long = /--(?:no-)?([a-z0-9-]+)/.exec(flags)?.[1] ?? '';
  return long.replace(/-([a-z0-9])/g, (_m, c: string) => c.toUpperCase());
}

/** Turn commander's parsed options back into the engine's option record. */
export function engineOptions(spec: Spec, parsed: Record<string, unknown>): Record<string, string | boolean> {
  const out: Record<string, string | boolean> = {};
  for (const o of spec.opts) {
    if (o.key === 'no-project-profile') continue;
    const v = parsed[attrOf(o.flags)];
    if (v === undefined) continue;
    if (o.key === 'project-profile') {
      // `--project-profile <p>` and `--no-project-profile` share commander's attribute.
      if (v === false) out['no-project-profile'] = true;
      else if (typeof v === 'string') out['project-profile'] = v;
      continue;
    }
    out[o.key] = typeof v === 'string' || typeof v === 'boolean' ? v : String(v);
  }
  return out;
}

/** What the scan command does when --llm or --llm-verify is given. */
export type ScanLlmHandler = (path: string, options: Record<string, string | boolean>) => Promise<void>;

export function registerBaseCommands(program: Command, scanLlm: ScanLlmHandler): void {
  for (const spec of BASE_SPECS) {
    const cmd = program.command(spec.args ? `${spec.name} ${spec.args}` : spec.name).description(spec.description);
    for (const a of spec.aliases ?? []) cmd.alias(a);
    for (const o of spec.opts) cmd.option(o.flags, o.help);
    cmd.action(async (...actionArgs: unknown[]) => {
      // commander passes the declared arguments, then the options, then the command.
      const command = actionArgs[actionArgs.length - 1] as Command;
      const positional = actionArgs.slice(0, -2).filter((x): x is string => typeof x === 'string');
      // `[path]` defaults to `.` (cognium-ai's convention, inventory §1).
      if (positional.length === 0 && ['scan', 'metrics', 'sbom'].includes(spec.name)) positional.push('.');
      const options = engineOptions(spec, command.opts());
      if (spec.name === 'scan' && (options.llm === true || options['llm-verify'] === true)) {
        await scanLlm(positional[0] ?? '.', options);
        return;
      }
      if (spec.name === 'passes') {
        runPasses(positional[0], options.json === true);
        return;
      }
      delete options.llm;
      delete options['llm-verify'];
      await runCommand(spec.engine ?? spec.name, positional, options);
    });
  }
}
