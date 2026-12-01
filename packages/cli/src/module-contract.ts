/**
 * The command-module seam .
 *
 * An optional package registers extra commands on the `cognium` CLI. The
 * default specifier is `circle-ir-ai/cli` (PolyForm-NC). The seam mirrors the
 * server's `ToolModule` (`@cognium/mcp-server` `modules.ts`): the same five
 * fields, the same `major.minor` rule against the installed `circle-ir`, and
 * the same enablement, so "which state am I in" has one answer on both doors.
 *
 * This file is the contract. It describes the seam structurally and imports
 * nothing: a module implements it without depending on `cognium` or on
 * commander. A module that is absent loads nothing; one that is present but
 * wrong (shape, `circle-ir` minor, failed import) is refused with one line on
 * stderr, and each AI command name then prints one refusal line naming the
 * install. The CLI's base commands run either way.
 *
 * Contract version: 1.1 (cognium 5.1.0; additive over 1: `CommandAnalysis.stats`).
 */

/** The licence state, identical to the server's `LicenceState`. */
export type CommandLicenceState = 'floor' | 'extended' | 'commercial';

/** The verdict on a configured licence token, identical to the server's. */
export interface CommandLicenceVerdict {
  /** `absent` · `malformed` · `no-key` · `invalid-signature` · `expired` · `valid` (the server's `LicenceStatus`). */
  readonly status: string;
  readonly detail?: string;
}

/** What this install may offer: the server's `Enablement`, unchanged. */
export interface CommandEnablement {
  /** At least one optional module resolved and loaded. */
  readonly installed: boolean;
  /** A configured endpoint (`COGNIUM_ENDPOINT`), verbatim and opaque. */
  readonly endpoint?: string;
  readonly licence: CommandLicenceVerdict;
  readonly state: CommandLicenceState;
}

/**
 * A handle on the base's `circle-ir` analysis of a project.
 *
 * `project(root)` resolves to the result of `circle-ir`'s `analyzeProject`
 * over the files the base would scan under `root` (same skip rules, same
 * language detection), computed once per root per process and shared with
 * any other command in the same run. A command whose operation accepts an
 * injected analysis reads it instead of parsing again; one that does not yet
 * parses as today, and says so in its module's `gaps` list.
 */
export interface CommandAnalysis {
  /** The installed `circle-ir` version, e.g. `4.23.0`. */
  readonly circleIrVersion: string;
  /** Analyse (or reuse) the project under `root`. The value is circle-ir's `ProjectAnalysis`. */
  project(root: string, opts?: { readonly language?: string; readonly excludeTests?: boolean }): Promise<unknown>;
  /**
   * Since 5.1 (contract 1.1): how many analyses this run computed, and how
   * many `project()` calls reused one. A module reads it to check, or to
   * report, that a command took the base's analysis instead of parsing again.
   * Optional so a module typed against contract 1 still matches.
   */
  stats?(): { readonly computed: number; readonly reused: number };
}

export interface CommandContext {
  readonly enablement: CommandEnablement;
  readonly analysis: CommandAnalysis;
  /** Directories commands may read, as real paths; `undefined` means unconfined (the CLI default). */
  readonly allowedRoots?: readonly string[];
  /** Exit codes of the CLI contract (contract §4), so module commands use the same ones. */
  readonly exitCodes: {
    /** Ran; nothing at or above `--severity`. */
    readonly ok: 0;
    /** Findings at or above `--severity`. */
    readonly findings: 1;
    /** Usage or config error. */
    readonly usage: 2;
    /** Analysis incomplete; only with `--fail-on-partial`. */
    readonly partial: 3;
  };
}

/**
 * The subset of a commander `Command` a module may use. It is structural so a
 * module can type against it without importing commander; at run time it is
 * commander's own object (commander ^15).
 */
export interface CommandRegistrar {
  command(nameAndArgs: string): CommandRegistrar;
  description(text: string): CommandRegistrar;
  option(flags: string, description?: string, defaultValue?: unknown): CommandRegistrar;
  requiredOption(flags: string, description?: string, defaultValue?: unknown): CommandRegistrar;
  alias(name: string): CommandRegistrar;
  action(fn: (...args: any[]) => void | Promise<void>): CommandRegistrar;
}

export interface CommandModule {
  /** Stable identifier, used in `version`, `doctor` and refusal lines. */
  readonly id: string;
  /** The module's own version. */
  readonly version: string;
  /** SPDX-style licence identifier of the module's terms. */
  readonly licence: string;
  /** The `circle-ir` it was built against, `major.minor` (a full version is accepted; only `major.minor` is compared). */
  readonly circleIrRange: string;
  /**
   * The top-level command names this module registers. The CLI reserves them
   * and, when the module is absent or refused, registers a stub per name that
   * prints one refusal line and exits 2. Must match what `register` adds.
   */
  readonly commands: readonly string[];
  /** Optional: commands that parse again instead of reading `ctx.analysis` (the module seam's recorded gap). */
  readonly gaps?: readonly string[];
  /** Register the commands on the root program. Called once, synchronously. */
  register(program: CommandRegistrar, ctx: CommandContext): void;
  /**
   * Optional: the model-backed scan (`cognium scan --llm [--llm-verify]`,
   * contract §3). The base declares `--llm` and `--llm-verify` on `scan` itself;
   * when either is given, the CLI hands the whole run to `run` with the
   * engine's option record (keys as typed, e.g. `format`, `severity`,
   * `llm-verify`). With no module serving it, `--llm` prints one refusal line
   * and exits 2. `run` sets `process.exitCode` by the contract's codes.
   */
  readonly scanLlm?: {
    run(path: string, options: Readonly<Record<string, string | boolean>>, ctx: CommandContext): Promise<void>;
  };
}

/** The command names the plan's AI tier defines (contract §3). Used for refusal stubs when no module loads. */
export const AI_COMMANDS: readonly string[] = [
  'secrets',
  'bom',
  'understand',
  'spec-diff',
  'analyze-skill',
  'quality',
  'health',
  'generate-spec',
  'cluster',
];

/** The default specifier the loader tries. `COGNIUM_CLI_MODULES` overrides it (`none` loads nothing). */
export const DEFAULT_COMMAND_MODULE_SPECIFIERS: readonly string[] = ['circle-ir-ai/cli'];
export const ENV_CLI_MODULES = 'COGNIUM_CLI_MODULES';
