/**
 * `deadcode`, `reach` and `depcalls` with `-f json`: the MCP tools' answer
 * (`find_dead_code`, `removal_reach`, `dependency_calls`), byte for byte.
 * Text and SARIF stay on the CLI's own formatters (graph-facts.ts).
 *
 * The flags map onto the tool's inputs one to one:
 *
 * | CLI                        | tool input                          |
 * |----------------------------|-------------------------------------|
 * | `[path]`                   | `project_root`                      |
 * | `-l, --language`           | `language`                          |
 * | `--root-kinds a,b`         | `root_kinds: [a, b]`                |
 * | `--verdicts a,b`           | `verdicts` (CLI default `dead,may-be-live`) |
 * | `--base <dir>`             | `baseline_root`                     |
 * | `--base <git ref>`         | `baseline_root`: the ref, exported to a temporary directory |
 * | `--artifact`               | `artifact`                          |
 * | `--jar`                    | `jar_path`                          |
 * | `--maven-repo`             | `maven_repo_dir`                    |
 * | `--limit <n>`              | `limit` (CLI default: no cut)       |
 *
 * `--bound-registrations` and `--exported-packages` (Java) are the CLI's own
 * engine options; the handler takes them as host options, so the answer is
 * still the tool's code, for a request the tool list cannot express yet.
 */
import {
  checkDirectory,
  materializeBase,
  type DeadCodeCliOptions,
  type DepCallsCliOptions,
  type ReachCliOptions,
} from './graph-facts.js';
import { UsageError } from './utils/options.js';
import { NO_LIMIT, parseLimit, toolAnswer } from '../one-answer.js';

type Raw = Record<string, unknown>;

/** `--limit` is a JSON option: the text and SARIF reports list everything. */
export function graphJsonLimit(raw: Raw, format: string): number {
  const limit = parseLimit(raw.limit);
  if (limit !== undefined && format !== 'json') throw new UsageError('--limit applies to -f json only');
  return limit ?? NO_LIMIT;
}

function graphOptions(o: { boundRegistrations: boolean; exportedPackages: boolean }) {
  return {
    ...(o.boundRegistrations ? { boundRegistrations: true } : {}),
    ...(o.exportedPackages ? { exportedPackages: true } : {}),
  };
}

export function deadCodeToolArgs(target: string, opts: DeadCodeCliOptions, limit: number): Record<string, unknown> {
  return {
    project_root: checkDirectory(target),
    ...(opts.language ? { language: opts.language } : {}),
    ...(opts.rootKinds ? { root_kinds: opts.rootKinds } : {}),
    verdicts: opts.verdicts,
    limit,
  };
}

export async function deadCodeToolJson(target: string, opts: DeadCodeCliOptions, limit: number): Promise<string> {
  return (await toolAnswer('find_dead_code', deadCodeToolArgs(target, opts, limit), graphOptions(opts))).text;
}

export async function reachToolJson(target: string, opts: ReachCliOptions, limit: number): Promise<string> {
  const head = checkDirectory(target);
  const base = materializeBase(head, opts.base);
  try {
    const args = {
      project_root: head,
      baseline_root: base.dir,
      ...(opts.language ? { language: opts.language } : {}),
      ...(opts.rootKinds ? { root_kinds: opts.rootKinds } : {}),
      limit,
    };
    return (await toolAnswer('removal_reach', args, graphOptions(opts))).text;
  } finally {
    base.cleanup();
  }
}

export function depCallsToolArgs(target: string, opts: DepCallsCliOptions, limit: number): Record<string, unknown> {
  return {
    project_root: checkDirectory(target),
    artifact: opts.artifact,
    ...(opts.jar ? { jar_path: opts.jar } : {}),
    ...(opts.mavenRepo ? { maven_repo_dir: opts.mavenRepo } : {}),
    limit,
  };
}

export async function depCallsToolJson(target: string, opts: DepCallsCliOptions, limit: number): Promise<string> {
  return (await toolAnswer('dependency_calls', depCallsToolArgs(target, opts, limit))).text;
}
