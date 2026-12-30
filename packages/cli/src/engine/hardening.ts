/**
 * The `hardening` category: security rules that are real checks but not
 * source-to-sink attacker flows (weak primitives, cookie and header settings,
 * log and header encoding, trust-boundary and cache findings).
 *
 * `scan --category security` leaves them out; `--category security,hardening`
 * reports them, and `--category hardening` reports only them.
 *
 * Without `--category`, nothing changes: every finding is reported. A
 * `categories` list in `cognium.config.json` that names `security` also keeps
 * reporting them (see `categoriesFromConfig`).
 *
 * Why a category and not `--include-speculative`: that flag is circle-ir's
 * `includeSpeculative`, an analysis option for low-confidence heuristics.
 * These rules are high-confidence, so reusing it would mix two meanings and
 * would change what circle-ir returns to every other consumer. This filter
 * runs in the CLI only and does not change the analysis.
 *
 * Findings keep category `security` in the JSON and SARIF output; only the
 * `--category` selection treats them as `hardening`.
 */
import { UsageError } from './utils/options.js';
import { termSafe } from './utils/term-safe.js';

/** Categories accepted by `--category` and written by `cognium init`. */
export const VALID_CATEGORIES: readonly string[] = [
  'security', 'hardening', 'reliability', 'performance', 'maintainability', 'architecture',
];

/**
 * Finding types that belong to `hardening`. An explicit list: a rule added
 * later stays in `security` until it is named here.
 *
 * A finding's `type` is a rule id for pass findings and a sink type for
 * taint flows and cross-file taint paths, so both spellings are listed.
 */
const HARDENING_TYPES: ReadonlySet<string> = new Set([
  // Taint sink types whose flow is not an attacker path to a dangerous sink
  'log_injection',          // CWE-117
  'crlf',                   // CWE-113
  'external_taint_escape',  // taint leaving the analysed code (CWE-20 in the CLI, CWE-668 in the pass registry)
  'trust_boundary',         // CWE-501
  'cache_poisoning',        // CWE-524
  'weak_random', 'weak_hash', 'weak_crypto', 'insecure_cookie',
  // Rule ids: weak primitives and cookie settings
  'weak-random', 'weak-hash', 'weak-crypto', 'insecure-cookie',
  // Rule ids: password handling
  'weak-password-hash', 'weak-password-encoding', 'plaintext-password-storage', 'cleartext-credential-transport',
  // Rule ids: data exposure in logs, caching
  'sensitive-data-in-log', 'cache-no-vary',
  // Rule ids: framing headers
  'missing-x-frame-options', 'x-frame-options-allow-from', 'missing-csp-frame-ancestors', 'xfo-csp-mismatch',
  // Rule ids: CORS settings that are configuration, not a reflected origin
  // (cors-reflected-origin and cors-null-origin stay in `security`)
  'cors-wildcard-origin', 'cors-http-origin',
  // Rule ids: HTML markup checks
  'html-autocomplete-sensitive', 'html-form-action-javascript', 'html-inline-event-handler',
  'html-javascript-uri', 'html-missing-noopener', 'html-missing-sandbox', 'html-missing-sri', 'html-mixed-content',
]);

export function isHardeningType(type: string | undefined): boolean {
  return type !== undefined && HARDENING_TYPES.has(type);
}

/**
 * Whether a pass in the pass registry produces `hardening` findings, for
 * `cognium passes hardening`. The registry names some passes with hyphens
 * (`log-injection`) where their findings use the sink type (`log_injection`),
 * and names the external-taint-escape pass `external-taint`; neither is a
 * finding type, so this is only used for listing passes.
 */
export function isHardeningPass(ruleId: string): boolean {
  return isHardeningType(ruleId) || isHardeningType(ruleId.replace(/-/g, '_')) || ruleId === 'external-taint';
}

/**
 * The category a finding is filtered under. Only `security` findings can move
 * to `hardening`; every other category is returned as it is (lower-cased).
 */
export function filterCategory(category: string, type: string | undefined): string {
  const c = category.toLowerCase();
  return c === 'security' && isHardeningType(type) ? 'hardening' : c;
}

/**
 * `--category`: every name must be a valid category. A typo such as `securty` used to filter out every
 * finding and exit 0.
 */
export function parseCategory(raw: unknown, source = '--category'): string | undefined {
  if (raw === undefined) return undefined;
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new UsageError(`${source} requires a value. Valid categories: ${VALID_CATEGORIES.join(', ')}`);
  }
  const parts = raw.split(',').map(c => c.trim().toLowerCase()).filter(c => c.length > 0);
  if (parts.length === 0) {
    throw new UsageError(`${source} requires a value. Valid categories: ${VALID_CATEGORIES.join(', ')}`);
  }
  for (const p of parts) {
    if (!VALID_CATEGORIES.includes(p)) {
      throw new UsageError(`unknown category '${termSafe(p)}' in ${source}. Valid categories: ${VALID_CATEGORIES.join(', ')}`);
    }
  }
  return parts.join(',');
}

/**
 * The categories a `categories` list in `cognium.config.json` selects. A list
 * that names `security` but not `hardening` was written before `hardening`
 * existed, so it keeps reporting those findings; to leave them out, pass
 * `--category security` on the command line (which takes precedence).
 * An entry that is not a string or not a valid category is an error.
 */
export function categoriesFromConfig(categories: unknown): string[] {
  if (!Array.isArray(categories)) {
    throw new UsageError(`cognium.config.json: "categories" must be a list of category names. Valid categories: ${VALID_CATEGORIES.join(', ')}`);
  }
  for (const c of categories as unknown[]) {
    if (typeof c !== 'string') {
      throw new UsageError(`cognium.config.json: "categories" must be a list of category names. Valid categories: ${VALID_CATEGORIES.join(', ')}`);
    }
  }
  const lower = parseCategory(categories.join(','), 'cognium.config.json "categories"')!.split(',');
  return lower.includes('security') && !lower.includes('hardening') ? [...lower, 'hardening'] : lower;
}

/**
 * Pass-registry entries with the hardening passes moved out of `security`
 * into `hardening`, so `cognium passes` lists them where `scan --category`
 * treats them.
 */
export function withHardeningCategory<T extends { rule_id: string; category: string }>(entries: readonly T[]): T[] {
  return entries.map(e => (e.category === 'security' && isHardeningPass(e.rule_id) ? { ...e, category: 'hardening' } : e));
}
