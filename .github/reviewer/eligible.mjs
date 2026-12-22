/**
 * Which pull requests the reviewer may review with its key.
 *
 * The workflow runs on `pull_request_target`, so the job has this repository's secrets even when the
 * pull request comes from a fork. That is safe only because nothing from the pull request runs: the
 * checkout is the base branch and the diff is read over the API as text. It is still a reason to
 * spend the key only on branches pushed to this repository by someone with write access, so:
 *
 * - a pull request whose head is in another repository (a fork, or a deleted one) is NOT reviewed.
 *   It gets a note in the check summary and no bot verdict; a maintainer reviews it.
 * - a draft is not reviewed until it is marked ready, so work in progress costs nothing.
 *
 * The workflow decides this with the same rule in its `if:` expressions. This module is the second
 * check, run by `review.mjs` itself, so a later edit to the workflow cannot quietly widen it.
 *
 * Run as a script (`node eligible.mjs`), it reads the event payload Actions wrote to
 * `$GITHUB_EVENT_PATH`, prints the decision, appends `review=true|false` to `$GITHUB_OUTPUT`, and
 * writes the note into the step summary.
 */
import { appendFileSync, readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { outcomeBlock } from './outcome.mjs';

/**
 * @param {{ draft?: boolean, head?: { repo?: { full_name?: string } | null } } | undefined} pr
 *   `github.event.pull_request`
 * @param {string} repository `github.repository`, `owner/name`
 * @returns {{ review: boolean, reason: 'same-repo' | 'draft' | 'fork' | 'no-pull-request', note: string }}
 */
export function eligibility(pr, repository) {
  if (!pr || typeof pr !== 'object') {
    return { review: false, reason: 'no-pull-request', note: 'This run has no pull request in its event, so there is nothing to review.' };
  }
  const head = pr.head?.repo?.full_name;
  // Compared exactly, and case-insensitively only because GitHub treats owner and name that way. A
  // missing head repository (a fork that was deleted) is not this repository.
  if (!head || !repository || head.toLowerCase() !== String(repository).toLowerCase()) {
    return {
      review: false,
      reason: 'fork',
      note: `This pull request comes from \`${head ?? 'a deleted repository'}\`, not \`${repository}\`. `
        + 'The reviewer bot reviews only branches pushed to this repository, so it posted no verdict here. '
        + 'A maintainer reviews this pull request instead.',
    };
  }
  if (pr.draft === true) {
    return { review: false, reason: 'draft', note: 'This pull request is a draft. It is reviewed when it is marked ready for review.' };
  }
  return { review: true, reason: 'same-repo', note: '' };
}

/* c8 ignore start */
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8'));
  const d = eligibility(event.pull_request, process.env.GITHUB_REPOSITORY);
  console.log(`review=${d.review} (${d.reason})`);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `review=${d.review}\n`);
  if (!d.review) {
    console.log(`::notice title=reviewer skipped::${d.note}`);
    if (process.env.GITHUB_STEP_SUMMARY) {
      appendFileSync(process.env.GITHUB_STEP_SUMMARY, outcomeBlock('not-eligible', d.note));
    }
  }
}
/* c8 ignore stop */
