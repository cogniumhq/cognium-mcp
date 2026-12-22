/**
 * Did this run read the whole change? — and what an APPROVE must do when it did not.
 *
 * WHY THIS EXISTS. A reviewer that writes "3 file(s) did not fit and were not read" in its own
 * footer and posts `APPROVE` in the same breath is not disclosing a limit, it is contradicting
 * itself, and nothing downstream reads a footer: the approval is what counts. This has happened in
 * practice with the reviewer this one was ported from.
 *
 * So the disclosure and the verdict are computed from ONE value here, and `review.mjs` cannot print
 * the one without honouring the other.
 *
 * WHAT COUNTS AS UNREAD. Only files that were worth reading and were not read. `review.mjs` already
 * draws that line itself: `skipped` is "no review value: named, not sent" (lockfiles, images,
 * snapshots — nobody reviews those by hand either), and `dropped` is "worth reading, but the budget
 * ran out". A skipped lockfile is not a gap in the review; a dropped source file is.
 *
 * WHAT IT DOES NOT DO. It does not touch `REQUEST_CHANGES` or `OWNER_DECISION`. Neither clears a
 * pull request, so neither can be made unsafe by a partial read, and the findings a partial read
 * did produce are worth posting. Only an APPROVE is withheld — the same place, and the same shape,
 * as the approval GitHub itself may refuse (see `approvalRefused` in `review.mjs`).
 */

/**
 * Every way this run saw less than the change, newest-disclosure-first. Empty means the whole
 * reviewable diff reached the model.
 *
 * `text` is the sentence that goes in the review footer verbatim, so the gate and the disclosure
 * can never say different things about the same run.
 */
export const unreadReasons = ({ dropped = [], nopatch = [], allFiles = true } = {}) => {
  const reasons = [];
  if (dropped.length) {
    reasons.push({
      kind: 'dropped',
      files: [...dropped],
      // Kept to the byte: it is what a person searching the review history will grep for.
      text: `${dropped.length} file(s) did not fit and were not read: ${dropped.join(', ')}`,
    });
  }
  if (nopatch.length) {
    reasons.push({
      kind: 'nopatch',
      files: [...nopatch],
      text: `GitHub returned no patch for ${nopatch.length} file(s), so their contents were not read: `
        + `${nopatch.join(', ')}`,
    });
  }
  if (!allFiles) {
    reasons.push({
      kind: 'file-list',
      files: [],
      text: 'the file list was truncated past 2000 files, so an unknown number of files were never '
        + 'listed, let alone read',
    });
  }
  return reasons;
};

/**
 * `true` when this verdict must not be posted as an approval because the run did not read the whole
 * diff. APPROVE only — see the header.
 */
export const withholdForUnread = (event, reasons) => event === 'APPROVE' && reasons.length > 0;

/**
 * The notice that goes ABOVE the model's review on a withheld approval, so the first thing a reader
 * sees is what was not read rather than the verdict on what was.
 */
export const unreadHold = (reasons) => [
  '## Approval withheld: the reviewer did not read the whole diff',
  '',
  'The review below found nothing blocking **in what it was sent** — and it was not sent all of '
    + 'this change. An approval would claim a reach this run did not have, so it is posted as a '
    + 'comment instead: `reviewDecision` stays empty, and nothing merges on it.',
  '',
  '**Not read**',
  ...reasons.map((r) => `- ${r.text}`),
  '',
  '_A person must read the files named above before this merges. To get a machine verdict on them '
    + 'instead, split the pull request, or raise `MAX_DIFF` if the model has the context for it, and '
    + 're-run this check._',
  '',
  '---',
  // Two, not one: this is concatenated straight onto the model's review, and a rule with no blank
  // line after it swallows the review's first line into the horizontal rule in some renderers.
  '',
  '',
].join('\n');
