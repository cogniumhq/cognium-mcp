/**
 * A per-file taint flow's severity, as the `cognium` CLI reports it.
 *
 * The rule's own severity for the sink type, lowered by three tags the engine
 * puts on a flow (cognium-mcp#162):
 *   - a JSX `href` in a project on React 19 or later goes to `low`;
 *   - a sink at a library API surface, or a spawn-family call with an argument
 *     array and no shell, goes to `medium` at most.
 *
 * The same policy as `applyTagSeverityDowngrade` in the CLI
 * (`packages/cli/src/engine/formatters.ts`), so `scan` and the CLI give one
 * severity for the same flow.
 */

import { RULE_DEFINITIONS, REACT_BLOCKS_JAVASCRIPT_URL_TAG, type SinkType } from 'circle-ir';

export type Severity = 'critical' | 'high' | 'medium' | 'low';

/** Mirrors `LIBRARY_API_SURFACE_TAG` in circle-ir (not exported from its entry point). */
export const LIBRARY_API_SURFACE_TAG = 'library-api-surface:caller-responsibility';

/** Mirrors `ARGV_NO_SHELL_TAG` in circle-ir (not exported from its entry point). */
export const ARGV_NO_SHELL_TAG = 'argv-no-shell:argument-injection';

/** `severity` lowered for the tags above; anything else passes through unchanged. */
export function applyTagSeverityDowngrade(severity: Severity, tags: readonly string[] | undefined): Severity {
  if (!tags) return severity;
  if (tags.includes(REACT_BLOCKS_JAVASCRIPT_URL_TAG)) return 'low';
  if (!(tags.includes(LIBRARY_API_SURFACE_TAG) || tags.includes(ARGV_NO_SHELL_TAG))) return severity;
  if (severity === 'critical' || severity === 'high') return 'medium';
  return severity;
}

/** The reported severity of one per-file taint flow. */
export function flowSeverity(flow: { sink_type: string; tags?: readonly string[] }): Severity {
  const rule = RULE_DEFINITIONS[flow.sink_type as SinkType] as { severityLevel?: Severity } | undefined;
  return applyTagSeverityDowngrade(rule?.severityLevel ?? 'high', flow.tags);
}
