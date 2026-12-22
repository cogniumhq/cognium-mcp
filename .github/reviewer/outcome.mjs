/**
 * The one line that says WHICH of the reviewer's endings this run reached.
 *
 * The `review` check has two states, green and red. A reviewer that crashed on a network blip, a
 * reviewer with no API key, and a reviewer that read the diff and deliberately withheld approval
 * would all be "review — failure" on the pull request, and the only way to tell them apart would be
 * to open the run.
 *
 * `review.mjs` is run as `node review.mjs 2>&1 | tee -a "$GITHUB_STEP_SUMMARY"`, so anything it
 * prints is already the check's own summary. This gives that summary a heading with a stable cause
 * id in it, printed exactly once, as the last thing before the exit. Nothing parses these ids; they
 * are for the person who opens the pull request and wants the answer without opening the run.
 *
 * Kept pure and in its own file so the catalogue can be pinned: a new ending that invents its own
 * id, or one that quietly stops naming itself, is a test failure.
 */

/**
 * Every ending this reviewer has, and the one sentence each means. The ids are the vocabulary of
 * the summary heading; the sentences are what a person reads under it.
 */
export const OUTCOMES = Object.freeze({
  approved: 'The reviewer read the diff, found nothing blocking, and approved this head.',
  'changes-requested': 'The reviewer read the diff and asked for changes. This is a verdict about your change.',
  'owner-decision': 'The risk map reserves a path in this change for a person. No defect was found; merging is how the owner accepts it.',
  'diff-unread': 'The diff did not fit in one model call, so part of this change was never read and it was not approved. A person must read the files named in the review.',
  'checks-not-green': 'The review found nothing blocking, but the checks on this commit are failing or unfinished, so no approval was posted.',
  'checks-unreadable': "The reviewer could not read this head's checks, so it could not tell a green head from a red one and refused to approve. This is the runner's network, not your change.",
  'model-unreachable': 'The reviewer could not reach the model API, so no verdict was recorded. This is the runner or the API, not your change.',
  'github-unreachable': 'The reviewer could not reach the GitHub API, so it never reached a verdict. This is the runner\'s network, not your change.',
  'not-configured': 'The reviewer is not configured on this repository (the model key), so nothing reviewed this change. A check cannot be green with no review behind it.',
  'not-eligible': 'The reviewer does not review this pull request (it comes from a fork, or it is a draft), so it posted no verdict. The note below says which; a maintainer reviews a fork\'s pull request instead.',
  'approval-rejected': 'GitHub rejected the approval for a reason the reviewer does not recognise as the repository\'s approval policy, so no approval was recorded. The reason is in the job log; this is GitHub\'s answer, not a judgement on your change.',
  'no-review-posted': 'The reviewer ran to the end but no review is on the pull request, so nothing judged this change.',
  crashed: 'The reviewer stopped on an unexpected error before reaching a verdict. This is a defect in the reviewer, not a judgement on your change.',
});

/**
 * The summary block for an ending: a heading carrying the cause id, the catalogue sentence, and
 * whatever detail the caller has. Trailing newline, so it stands apart from the log above it.
 *
 * An unknown id is a programming error and says so rather than printing a blank heading — the one
 * failure mode worse than an un-named ending is a confidently mis-named one.
 */
export const outcomeBlock = (cause, detail = '') => {
  const sentence = OUTCOMES[cause] ?? `(no catalogue entry for \`${cause}\` — .github/reviewer/outcome.mjs)`;
  return ['', `### reviewer outcome: ${cause}`, '', sentence, ...(detail ? ['', detail] : []), ''].join('\n');
};
