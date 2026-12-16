/**
 * The optional command-module loader.
 *
 * Same rule as the server's `loadModules`: never throws, a module that is not
 * installed is the ordinary case and loads nothing, and a module that is
 * present but wrong is refused with one line. The `major.minor` check against
 * the installed circle-ir is the server's own `checkCircleIrRange`, so the two
 * doors agree on which builds may load.
 */
import { checkCircleIrRange } from '@cognium/mcp-server';
import {
  DEFAULT_COMMAND_MODULE_SPECIFIERS,
  ENV_CLI_MODULES,
  type CommandModule,
} from './module-contract.js';
import { installedCircleIr } from './analysis.js';

export interface CommandModuleRefusal {
  readonly specifier: string;
  readonly reason: string;
  readonly id?: string;
  readonly version?: string;
  readonly builtAgainst?: string;
  readonly installed?: string;
}

export interface LoadCommandModulesResult {
  readonly modules: readonly CommandModule[];
  readonly refusals: readonly CommandModuleRefusal[];
}

export interface LoadCommandModulesOptions {
  readonly specifiers?: readonly string[];
  readonly installedCircleIr?: string;
  readonly importer?: (specifier: string) => Promise<unknown>;
}

export function commandModuleSpecifiers(env: NodeJS.ProcessEnv = process.env): readonly string[] {
  const raw = env[ENV_CLI_MODULES];
  if (raw === undefined) return DEFAULT_COMMAND_MODULE_SPECIFIERS;
  const trimmed = raw.trim();
  if (trimmed === '' || trimmed === 'none') return [];
  return trimmed.split(',').map((s) => s.trim()).filter((s) => s !== '');
}

export function isCommandModule(value: unknown): value is CommandModule {
  if (typeof value !== 'object' || value === null) return false;
  const m = value as Record<string, unknown>;
  return (
    typeof m.id === 'string' &&
    typeof m.version === 'string' &&
    typeof m.licence === 'string' &&
    typeof m.circleIrRange === 'string' &&
    Array.isArray(m.commands) &&
    (m.commands as unknown[]).every((c) => typeof c === 'string') &&
    typeof m.register === 'function'
  );
}

function moduleFrom(imported: unknown): CommandModule | null {
  if (isCommandModule(imported)) return imported;
  const ns = imported as Record<string, unknown> | null;
  if (!ns) return null;
  for (const key of ['default', 'commandModule', 'module']) {
    if (isCommandModule(ns[key])) return ns[key] as CommandModule;
  }
  return null;
}

export async function loadCommandModules(opts: LoadCommandModulesOptions = {}): Promise<LoadCommandModulesResult> {
  const specifiers = opts.specifiers ?? commandModuleSpecifiers();
  const installed = opts.installedCircleIr ?? installedCircleIr();
  const importer = opts.importer ?? ((s: string) => import(/* @vite-ignore */ s));
  const modules: CommandModule[] = [];
  const refusals: CommandModuleRefusal[] = [];
  for (const specifier of specifiers) {
    let imported: unknown;
    try {
      imported = await importer(specifier);
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'ERR_MODULE_NOT_FOUND' || code === 'MODULE_NOT_FOUND' || code === 'ERR_PACKAGE_PATH_NOT_EXPORTED') {
        // Not installed (or an older circle-ir-ai with no ./cli export): the floor is a supported way to run.
        if (code === 'ERR_PACKAGE_PATH_NOT_EXPORTED') {
          refusals.push({ specifier, reason: `the installed package has no ${specifier} entry (a circle-ir-ai release older than this CLI's module interface)` });
        }
        continue;
      }
      refusals.push({ specifier, reason: `failed to load: ${(err as Error).message}` });
      continue;
    }
    const mod = moduleFrom(imported);
    if (!mod) {
      refusals.push({ specifier, reason: 'does not export a command module' });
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

/** The one refusal line an AI command name prints when no module serves it. */
export function refusalLine(name: string, refusals: readonly CommandModuleRefusal[]): string {
  const why = refusals[0]?.reason;
  return (
    `cognium ${name}: this command comes from the optional circle-ir-ai module (PolyForm-NC), ` +
    (why ? `which was refused: ${why}. ` : 'which is not installed. ') +
    `Install it next to cognium: npm i -g circle-ir-ai (same circle-ir minor as cognium).`
  );
}
