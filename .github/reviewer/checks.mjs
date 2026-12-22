/**
 * How the reviewer reads the check runs on a head, apart from `review.mjs` (a script with side
 * effects at import) so it can be tested on its own.
 *
 * A check run is immutable. A re-run ADDS a row to the commit rather than replacing one, so a head
 * whose job was cancelled and then re-run green carries both rows for ever. Reading every row would
 * make `cancelled` a permanent verdict on that head: re-running the check would put another green
 * row BESIDE the red one and change nothing. GitHub's own rollup, branch protection and
 * `gh pr checks` all collapse to the newest run of each name; so does this.
 */

/**
 * The newest check run of each name, as GitHub's rollup reports it.
 *
 * Ordered by `started_at`, NOT by id: a re-run keeps the original job id, so ids on one commit are
 * not in time order. Ties keep the row seen last, which is the API's own order.
 *
 * Keyed by app as well as name, so two apps publishing one check name stay two checks and neither
 * can hide the other's failure.
 *
 * @param {Array<object>} runs check runs as the API returns them
 * @param {(r: object) => boolean} [isOwn] runs to drop entirely: the reviewer's own check
 * @returns {Array<object>} one run per app and name, in no particular order
 */
export function latestPerCheck(runs, isOwn = () => false) {
  const latest = new Map();
  for (const r of runs) {
    if (isOwn(r)) continue;
    const k = `${r.app?.slug ?? '?'} ${r.name}`;
    const prev = latest.get(k);
    if (!prev || String(r.started_at ?? '') >= String(prev.started_at ?? '')) latest.set(k, r);
  }
  return [...latest.values()];
}

/**
 * Is this check one an approval waits on?
 *
 * `required` (the `REQUIRED_CHECKS` names) narrows the set to exactly those names. Otherwise every
 * check counts except one this repository labels advisory: CI here names its second-opinion jobs
 * `… (advisory)` and runs them with `continue-on-error`, so their failure is not meant to hold a
 * pull request and must not hold an approval either.
 *
 * @param {string} name the check run name or status context
 * @param {string[]} [required] names from `REQUIRED_CHECKS`; empty means "every non-advisory check"
 */
export function counted(name, required = []) {
  if (required.length) return required.includes(name);
  return !/\(advisory\)\s*$/i.test(String(name));
}
