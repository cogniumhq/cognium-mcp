/**
 * `cognium passes`: the pass registry.
 *
 * circle-ir 4.25.0 exports the registry as code (`PASS_REGISTRY`,
 * `shippedPasses()`, cognium-dev #1491); the CLI and the server's
 * `cognium://passes` both read it. This package pins circle-ir 4.25.0,
 * which does not have it yet, so the adapter reads the export when the
 * installed circle-ir has it and otherwise falls back to the cognium-dev 4.24
 * listing. Follow-up: on the circle-ir 4.25 pin, drop the fallback.
 */
import * as circleIr from 'circle-ir';
import { handleListPasses } from './engine/engine.js';

/** The shape cognium-dev #1491 exports (circle-ir 4.25.0). */
export interface PassEntry {
  readonly number: string;
  readonly rule_id: string;
  readonly category: string;
  readonly cwe: readonly string[];
  readonly level: string;
  readonly status: string;
  readonly description: string;
}

export function registryFromCircleIr(mod: Record<string, unknown> = circleIr as unknown as Record<string, unknown>): ((category?: string) => PassEntry[]) | null {
  const shipped = mod.shippedPasses;
  return typeof shipped === 'function' ? (category?: string) => (shipped as (c?: string) => PassEntry[])(category) : null;
}

export function passesText(entries: readonly PassEntry[]): string {
  const byCat = new Map<string, PassEntry[]>();
  for (const e of entries) (byCat.get(e.category) ?? byCat.set(e.category, []).get(e.category)!).push(e);
  const lines: string[] = [];
  for (const [cat, list] of byCat) {
    lines.push('', `${cat.toUpperCase()} (${list.length} passes)`);
    for (const e of list) lines.push(`  ${e.rule_id.padEnd(34)} ${e.cwe.join(',').padEnd(18)} ${e.description}`);
  }
  return lines.join('\n') + '\n';
}

export function runPasses(category: string | undefined, json: boolean): void {
  const read = registryFromCircleIr();
  if (!read) {
    if (json) {
      process.stderr.write('cognium passes --json needs circle-ir 4.25 (the exported pass registry); this install has an older circle-ir\n');
      process.exitCode = 2;
      return;
    }
    handleListPasses(category);
    return;
  }
  const entries = read(category);
  process.stdout.write(json ? JSON.stringify(entries, null, 2) + '\n' : passesText(entries));
}
