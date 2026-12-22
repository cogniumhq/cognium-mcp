/**
 * One paid review per change, not one per push.
 *
 * Every merge to `main` puts the waiting pull requests behind, and taking `main` in is a push, so without
 * this the same diff would be sent to the model again each time. The model sees only the rules, the
 * title, the description and the diff. When none of those has changed, the answer it gave still stands for
 * the new head, and this run repeats it. The head's checks are still read and must still be green.
 *
 * Only an APPROVE or an OWNER_DECISION is repeated. A request for changes is always judged afresh.
 *
 * The marker is trusted only as the FIRST thing in a `github-actions[bot]` review, because a later position can
 * hold text an author wrote (a file or check name). Whoever can post as that identity can already write the
 * approval marker itself (verdict.mjs), so this adds no new way in.
 */
import { createHash } from 'node:crypto';

const MARKER = /^<!-- cognium-review-input: (APPROVE|OWNER_DECISION) ([0-9a-f]{64}) -->\n/;

/** The diff without what moves when only `main` moved: blob ids, and the line numbers of a hunk. */
export const stableDiff = (diff) => String(diff)
  .replace(/^index [0-9a-f]+\.\.[0-9a-f]+/gm, 'index')
  .replace(/^@@ -\d+(,\d+)? \+\d+(,\d+)? @@/gm, '@@$1$2 @@');

/** One id for everything the model is shown. Lengths are hashed too, so text cannot slide between parts. */
export const inputKey = ({ model, rules, repo, title, body, diff }) => {
  const h = createHash('sha256');
  for (const part of [model, rules, repo, title, body, stableDiff(diff)]) {
    const s = String(part ?? '');
    h.update(`${s.length}:`).update(s);
  }
  return h.digest('hex');
};

export const inputMarker = (event, key) => `<!-- cognium-review-input: ${event} ${key} -->\n`;

/** No HTML comment survives in model text: an echoed marker would otherwise be read as this reviewer's own. */
export const noMarkers = (text) => String(text).replace(/<!--/g, '&lt;!--');

/**
 * @param {Array<{user?: {login?: string}, state?: string, body?: string, commit_id?: string}>} reviews oldest first
 * @returns {{event: string, text: string, sha: string} | null} the newest bot review's answer, if it was for this input
 */
export const reusable = (reviews, key) => {
  const last = reviews.filter((r) => r.user?.login === 'github-actions[bot]').at(-1);
  const m = MARKER.exec(last?.body ?? '');
  if (!m || m[2] !== key || last.state === 'DISMISSED') return null;
  let text = last.body.slice(m[0].length);
  if (text.startsWith('## Approval withheld')) text = text.split(/\n---\n/).slice(1).join('\n---\n');
  return { event: m[1], text: text.split(/\n---\n/)[0].trim(), sha: last.commit_id ?? '' };
};
