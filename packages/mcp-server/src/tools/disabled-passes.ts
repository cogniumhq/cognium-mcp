/**
 * `scan`'s `disabledPasses` values are circle-ir pass identifiers.
 *
 * The engine matches them against the analysis pass name (`security-headers`),
 * the string a finding carries in `pass`. It has no switch for a finding
 * `rule_id`. Several passes emit rule_ids that are not their name
 * (`missing-x-frame-options` comes from `security-headers`), and an
 * unrecognised string is ignored, so a call that looks successful still
 * reports the finding (issue #73).
 *
 * circle-ir does not export the set of names it compares. The names below
 * are the string literals the installed engine passes to
 * `disabledPasses.has` / `includes`, plus `require-entry-path`, which is
 * compared through a constant. Reading the install keeps the set aligned
 * with the pinned circle-ir. A value outside that set is rejected.
 */

import { createRequire } from 'module';
import { readFileSync } from 'fs';
import { dirname, join } from 'path';

const HAS_OR_INCLUDES =
  /(?:options\.)?disabledPasses(?:\s*\?\?\s*\[\])?\)?\.(?:has|includes)\(\s*['"]([^'"]+)['"]\s*\)/g;

const REQUIRE_ENTRY_PATH = /RULE_ID_REQUIRE_ENTRY_PATH = ['"]([^'"]+)['"]/;

let cached: ReadonlySet<string> | undefined;

/** Pass identifiers the installed circle-ir build actually disables. */
export function enginePassIds(): ReadonlySet<string> {
  if (cached) return cached;
  const require = createRequire(import.meta.url);
  const root = dirname(require.resolve('circle-ir/package.json'));
  const analyzer = readFileSync(join(root, 'dist', 'analyzer.js'), 'utf8');
  const ids = new Set<string>();
  for (const match of analyzer.matchAll(HAS_OR_INCLUDES)) {
    if (match[1]) ids.add(match[1]);
  }
  const entryPath = readFileSync(join(root, 'dist', 'analysis', 'require-entry-path.js'), 'utf8');
  const entryRule = REQUIRE_ENTRY_PATH.exec(entryPath);
  if (entryRule?.[1] && entryPath.includes('disabledSet.has(RULE_ID_REQUIRE_ENTRY_PATH)')) {
    ids.add(entryRule[1]);
  }
  if (ids.size === 0) {
    throw new Error(
      'circle-ir exposes no disabledPasses identifiers; refusing to ignore disabledPasses values',
    );
  }
  cached = ids;
  return ids;
}

/**
 * Values in `requested` that are not pass identifiers, in first-seen order.
 * A repeated unknown value is reported once.
 */
export function unknownDisabledPasses(requested: readonly string[]): string[] {
  const known = enginePassIds();
  const seen = new Set<string>();
  const bad: string[] = [];
  for (const value of requested) {
    if (known.has(value) || seen.has(value)) continue;
    seen.add(value);
    bad.push(value);
  }
  return bad;
}

export interface FindingPass {
  rule_id: string;
  pass?: string;
}

/**
 * Validation error for values the engine would ignore. When this scan
 * emitted `rule_id`, the message names the pass identifier (`pass`) that
 * emitted it. Otherwise it says how to obtain that identifier.
 */
export function disabledPassesError(bad: readonly string[], findings: readonly FindingPass[]): string {
  return bad.map((value) => {
    const passes = new Set<string>();
    for (const finding of findings) {
      if (finding.rule_id === value && finding.pass) passes.add(finding.pass);
    }
    const emitted = [...passes].sort();
    if (emitted.length > 0) {
      const names = emitted.map((pass) => `"${pass}"`).join(', ');
      return (
        `disabledPasses value "${value}" is a finding rule_id. ` +
        `The pass identifier that emitted it is ${names} (the finding's pass field).`
      );
    }
    return (
      `disabledPasses value "${value}" is not a pass identifier this engine disables, ` +
      `and this scan emitted no finding with that rule_id. ` +
      `Obtain the pass identifier from the pass field of a finding. ` +
      `For example, a finding with rule_id "missing-x-frame-options" carries pass "security-headers".`
    );
  }).join('\n');
}
