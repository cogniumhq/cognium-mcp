/**
 * Optional tool modules — the one new seam.
 *
 * A module is a package that registers extra tools on this server over its
 * own library's functions. The server loads it, hands it the shared cache and
 * the computed enablement, and then stays out of the way: what a finding is,
 * and which of its own tools a module registers in a given state, are the
 * module's decisions, never the server's.
 *
 * The loader's contract is that **the server comes up either way**. A module
 * that is absent, broken, built against the wrong engine, or wrong in shape
 * is refused with one line on stderr — and reported to the client, see
 * `status.ts` — and the deterministic floor serves as normal. There is no
 * state in which a bad module takes the server down.
 */

import { createRequire, isBuiltin } from 'node:module';
import type { McpServer } from "@modelcontextprotocol/server";
import type { ToolContext } from './tools/types.js';

export interface ToolModule {
  /** Stable identifier, used in the startup line and refusal messages. */
  readonly id: string;
  /** The module's own version. */
  readonly version: string;
  /** SPDX-style licence identifier of the module's terms. */
  readonly licence: string;
  /**
   * The `circle-ir` the module was built against, as `major.minor` (a full
   * `major.minor.patch` is accepted and only its `major.minor` is compared).
   */
  readonly circleIrRange: string;
  /** Register the module's tools. Called once, synchronously. */
  register(server: McpServer, ctx: ToolContext): void;
}

export interface ModuleRefusal {
  /** The specifier that was tried, which may be all we know. */
  readonly specifier: string;
  /** One line, safe to print. */
  readonly reason: string;
  /** The module's `id`, once it was imported far enough to have one. */
  readonly id?: string;
  /** The module's own version, likewise. */
  readonly version?: string;
  /**
   * The `circle-ir` the module says it was built against, as it declared it.
   * Present on a version-skew refusal, which is the usual one (issue #26).
   */
  readonly builtAgainst?: string;
  /** The `circle-ir` installed next to this server, on the same refusals. */
  readonly installed?: string;
}

/**
 * The specifier the server looks for by default. It is data, not a
 * dependency: nothing in this package's manifest requires it, and if it does
 * not resolve the server simply runs at the floor.
 */
export const DEFAULT_MODULE_SPECIFIERS: readonly string[] = ['circle-ir-ai/mcp'];

/**
 * Override the specifier list. `none` or an empty value loads nothing. Each
 * entry must be a bare npm package specifier, see `checkModuleSpecifier`.
 */
export const ENV_MODULES = 'COGNIUM_MCP_MODULES';

/** npm's limit on a package name, scope included. */
const MAX_PACKAGE_NAME = 214;

/** One part of a package name: npm's rules for new names (lowercase, URL-safe, no leading `.` or `_`). */
const NAME_PART = '[a-z0-9][a-z0-9._~-]*';
/** A bare specifier: `name` or `@scope/name`, then any `/subpath` segments. */
const BARE_SPECIFIER = new RegExp(
  `^(?<name>(?:@${NAME_PART}/)?${NAME_PART})(?<subpath>(?:/[A-Za-z0-9._~-]+)*)$`,
);

/**
 * Why `specifier` may not be imported, or null when it may.
 *
 * Only a bare npm package specifier is accepted — `pkg`, `@scope/pkg`, either
 * with a subpath such as `/mcp` — which Node resolves from `node_modules` and
 * nowhere else. A URL of any scheme (`file:`, `data:`, `http:`, `node:`…), an
 * absolute or relative path, a `..` segment, whitespace, and the name of a
 * Node built-in are refused, so a mistaken or hostile value of
 * `COGNIUM_MCP_MODULES` cannot make the server run an arbitrary file or
 * inline code (issue #96).
 */
export function checkModuleSpecifier(specifier: string): string | null {
  if (/\s/.test(specifier)) return 'contains whitespace';
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(specifier)) return 'is a URL, not a package name';
  if (specifier.startsWith('/') || specifier.startsWith('\\') || specifier.startsWith('.') || specifier.includes('\\')) {
    return 'is a path, not a package name';
  }
  if (specifier.split('/').some((seg) => seg === '..' || seg === '.')) return 'contains a `.` or `..` segment';
  const m = BARE_SPECIFIER.exec(specifier);
  const name = m?.groups?.name;
  if (!m || name === undefined || name.length > MAX_PACKAGE_NAME) return 'is not an npm package name';
  if (isBuiltin(name)) return 'names a Node built-in, not a package';
  return null;
}

/** Quote a refused specifier for a one-line message: escaped, and cut short. */
function quoteSpecifier(specifier: string): string {
  const cut = specifier.length > 120 ? `${specifier.slice(0, 120)}…` : specifier;
  return JSON.stringify(cut);
}

export function moduleSpecifiers(env: NodeJS.ProcessEnv = process.env): readonly string[] {
  const raw = env[ENV_MODULES];
  if (raw === undefined) return DEFAULT_MODULE_SPECIFIERS;
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === 'none') return [];
  return trimmed.split(',').map((s) => s.trim()).filter((s) => s !== '');
}

const require_ = createRequire(import.meta.url);

/** The `circle-ir` actually installed next to this server. */
export function circleIrVersion(): string {
  try {
    return (require_('circle-ir/package.json') as { version: string }).version;
  } catch {
    // circle-ir is a hard dependency, so this should be unreachable; if the
    // install is broken enough to make it reachable, say so rather than
    // claiming a version.
    return 'unknown';
  }
}

/** `4.9.29` → `4.9`; `4.9` → `4.9`; anything else → null. */
export function majorMinor(version: string): string | null {
  const m = /^(\d+)\.(\d+)(?:\.|$)/.exec(version.trim());
  return m ? `${m[1]}.${m[2]}` : null;
}

export function isToolModule(value: unknown): value is ToolModule {
  if (typeof value !== 'object' || value === null) return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.id === 'string' &&
    typeof m.version === 'string' &&
    typeof m.licence === 'string' &&
    typeof m.circleIrRange === 'string' &&
    typeof m.register === 'function'
  );
}

/**
 * Decide whether a module may load against the installed engine.
 *
 * The comparison is `major.minor`, which is what the published contract
 * promises. Two consequences worth being explicit about: a patch-level
 * difference is accepted here and is caught instead by the pin check at
 * release time; and a module that declares a range this function cannot
 * parse is refused rather than assumed compatible.
 */
export function checkCircleIrRange(
  declared: string,
  installed: string,
): { ok: true } | { ok: false; reason: string } {
  const want = majorMinor(declared);
  const have = majorMinor(installed);
  if (!want) return { ok: false, reason: `declares an unreadable circle-ir range "${declared}"` };
  if (!have) return { ok: false, reason: `the installed circle-ir version "${installed}" is unreadable` };
  if (want !== have) {
    return {
      ok: false,
      reason: `was built against circle-ir ${want}, but circle-ir ${installed} is installed`,
    };
  }
  return { ok: true };
}

/** Pull a `ToolModule` out of whatever the specifier exported. */
function moduleFrom(imported: unknown): ToolModule | null {
  if (isToolModule(imported)) return imported;
  const ns = imported as Record<string, unknown> | null;
  if (!ns) return null;
  for (const key of ['default', 'toolModule', 'module']) {
    if (isToolModule(ns[key])) return ns[key] as ToolModule;
  }
  return null;
}

export interface LoadModulesResult {
  readonly modules: readonly ToolModule[];
  readonly refusals: readonly ModuleRefusal[];
}

export interface LoadModulesOptions {
  readonly specifiers?: readonly string[];
  /** The installed engine version. Injected by the range tests. */
  readonly installedCircleIr?: string;
  /**
   * Import hook. Injected by tests so no fixture package is needed. It is
   * only reached for a specifier `checkModuleSpecifier` accepts.
   */
  readonly importer?: (specifier: string) => Promise<unknown>;
}

/**
 * Try each specifier in order. Never throws: everything that can go wrong
 * comes back as a refusal.
 */
export async function loadModules(opts: LoadModulesOptions = {}): Promise<LoadModulesResult> {
  const specifiers = opts.specifiers ?? moduleSpecifiers();
  const installed = opts.installedCircleIr ?? circleIrVersion();
  const importer = opts.importer ?? ((s: string) => import(/* @vite-ignore */ s));

  const modules: ToolModule[] = [];
  const refusals: ModuleRefusal[] = [];

  for (const specifier of specifiers) {
    const bad = checkModuleSpecifier(specifier);
    if (bad !== null) {
      refusals.push({
        specifier,
        reason: `${quoteSpecifier(specifier)} ${bad}; only a bare npm package specifier such as \`pkg/mcp\` or \`@scope/pkg/mcp\` is loaded`,
      });
      continue;
    }

    let imported: unknown;
    try {
      imported = await importer(specifier);
    } catch (err) {
      const code = (err as { code?: string }).code;
      // Not installed is the ordinary case, not a fault: the floor is a
      // supported way to run, so it is not reported as a refusal.
      if (code === 'ERR_MODULE_NOT_FOUND' || code === 'MODULE_NOT_FOUND') continue;
      refusals.push({ specifier, reason: `failed to load: ${(err as Error).message}` });
      continue;
    }

    const mod = moduleFrom(imported);
    if (!mod) {
      refusals.push({ specifier, reason: 'does not export a tool module' });
      continue;
    }

    const range = checkCircleIrRange(mod.circleIrRange, installed);
    if (!range.ok) {
      refusals.push({
        specifier,
        reason: `${mod.id}@${mod.version} ${range.reason}`,
        id: mod.id,
        version: mod.version,
        builtAgainst: mod.circleIrRange,
        installed,
      });
      continue;
    }

    modules.push(mod);
  }

  return { modules, refusals };
}
