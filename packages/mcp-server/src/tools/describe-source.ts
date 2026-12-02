/**
 * `describe_source` tool — enumerate taint-source patterns known to
 * circle-ir for a given source category (e.g. `http_param`, `http_header`,
 * `db_input`, `env_input`, `file_input`).
 *
 * `db_result`, `env`, and `file` are aliases of `db_input`, `env_input`,
 * and `file_input`. The catalog names stay the ones the tool reports.
 *
 * Used by an LLM to answer "where would attacker-controlled data enter
 * this codebase from `http_body`?" without guessing framework APIs.
 */

import { z } from 'zod';
import type { ToolContext, ToolResult } from './types.js';
import { textResult, errorResult, READ_ONLY_ANNOTATIONS } from './types.js';
import { describeSourceOutputShape } from './output-shapes.js';
import { loadSourceCatalog } from '../resources/catalogs.js';

/**
 * Advertised names that are not catalog categories. Each one is the
 * same category as the catalog name it maps to.
 */
const SOURCE_TYPE_ALIASES: Readonly<Record<string, string>> = {
  db_result: 'db_input',
  env: 'env_input',
  file: 'file_input',
};

/** Catalog category for `source_type`, or the argument when it is already one. */
function resolveSourceType(sourceType: string): string {
  return SOURCE_TYPE_ALIASES[sourceType] ?? sourceType;
}

export const describeSourceInputShape = {
  source_type: z.string()
    .describe(
      'Source category, e.g. "http_param", "http_header", "http_body", "http_cookie", "db_input", "env_input", "file_input". ' +
      'Also accepted: "db_result" (same as "db_input"), "env" (same as "env_input"), "file" (same as "file_input").',
    ),
  language: z.enum(['java', 'javascript', 'typescript', 'python', 'go', 'rust', 'bash', 'html'])
    .optional()
    .describe('Restrict patterns to this language.'),
} as const;

export const describeSourceConfig = {
  title: 'Describe taint source category',
  description:
    'Return every taint-source pattern (method / class / property / annotation) that circle-ir treats as ' +
    'a source of the given category. Use when the LLM needs to know "which framework APIs count as an ' +
    'HTTP body source?" or "what constitutes an env-var source?"',
  inputSchema: describeSourceInputShape,
  outputSchema: describeSourceOutputShape,
  annotations: READ_ONLY_ANNOTATIONS,
} as const;

export function makeDescribeSourceHandler(_ctx: ToolContext) {
  return async (args: { source_type: string; language?: string }): Promise<ToolResult> => {
    const catalog = loadSourceCatalog();
    const sourceType = resolveSourceType(args.source_type);
    const matches = catalog.filter((s) => {
      if (s.type !== sourceType) return false;
      if (args.language && s.languages && !s.languages.includes(args.language as never)) return false;
      return true;
    });

    if (matches.length === 0) {
      const known = [...new Set(catalog.map((s) => s.type))].sort();
      return errorResult(
        `No source patterns for source_type "${args.source_type}"` +
        (args.language ? ` in language "${args.language}"` : '') +
        `. Known source types: ${known.join(', ')}`,
      );
    }

    return textResult({
      source_type: sourceType,
      language: args.language ?? 'any',
      totalPatterns: matches.length,
      patterns: matches.slice(0, 200).map((s) => ({
        method: s.method,
        class: s.class,
        property: s.property,
        object: s.object,
        annotation: s.annotation,
        methodAnnotation: s.methodAnnotation,
        severity: s.severity,
        returnTainted: s.returnTainted,
        paramTainted: s.paramTainted,
        propertyTainted: s.propertyTainted,
        languages: s.languages,
        note: s.note,
      })),
      truncated: matches.length > 200,
    });
  };
}
