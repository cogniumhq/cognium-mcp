/**
 * What this install is: the versions, the licence state and the modules.
 * `version` and `doctor` print it (contract §4.6), from one source.
 */
import { createRequire } from 'node:module';
import { computeEnablement, SERVER_VERSION, type Enablement } from '@cognium/mcp-server';
import { version } from './version.js';
import { installedCircleIr } from './analysis.js';
import type { LoadCommandModulesResult } from './loader.js';
import { buildInfo } from './engine/build-info.js';

const require_ = createRequire(import.meta.url);

function optionalVersion(pkg: string): string | null {
  try {
    return (require_(`${pkg}/package.json`) as { version: string }).version;
  } catch {
    return null;
  }
}

export interface InstallStatus {
  cognium: string;
  build: { gitSha: string; builtAt: string | null };
  circleIr: string;
  server: string;
  circleIrAi: string | null;
  node: string;
  enablement: Enablement;
  modules: Array<{ id: string; version: string; licence: string; commands: readonly string[] }>;
  refusals: Array<{ specifier: string; reason: string }>;
}

export function installStatus(loaded: LoadCommandModulesResult, env: NodeJS.ProcessEnv = process.env): InstallStatus {
  return {
    cognium: version,
    build: buildInfo,
    circleIr: installedCircleIr(),
    server: SERVER_VERSION,
    circleIrAi: optionalVersion('circle-ir-ai'),
    node: process.versions.node,
    enablement: computeEnablement({ installed: loaded.modules.length > 0, env }),
    modules: loaded.modules.map((m) => ({ id: m.id, version: m.version, licence: m.licence, commands: m.commands })),
    refusals: loaded.refusals.map((r) => ({ specifier: r.specifier, reason: r.reason })),
  };
}

export function statusLines(s: InstallStatus): string[] {
  const lines = [
    `cognium ${s.cognium}${s.build.builtAt ? ` (build ${s.build.gitSha} · ${s.build.builtAt})` : ''}`,
    `circle-ir ${s.circleIr}`,
    `@cognium/mcp-server ${s.server}`,
    `licence state: ${s.enablement.state} (token: ${s.enablement.licence.status}${s.enablement.endpoint ? '; endpoint configured' : ''})`,
  ];
  if (s.modules.length === 0) lines.push('modules: none (base commands only, MIT)');
  for (const m of s.modules) lines.push(`module ${m.id}@${m.version} (${m.licence}): ${m.commands.join(', ')}`);
  for (const r of s.refusals) lines.push(`module refused ${r.specifier}: ${r.reason}`);
  return lines;
}
