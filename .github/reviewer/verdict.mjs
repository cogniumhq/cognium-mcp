/**
 * The review verdict a merge gate can read, where Actions may not approve.
 *
 * GitHub answers an APPROVE review from `github-actions[bot]` with 422 unless the repository setting
 * "Allow GitHub Actions to create and approve pull requests" is on, and it is off here. So
 * `reviewDecision` cannot say APPROVED, and any gate reading it would hold every pull request for
 * ever. The reviewer therefore records an approval it could not post as a COMMENT carrying this
 * marker, and a gate reads the marker instead of the field.
 *
 * The marker binds the verdict to the exact head the run reviewed: a re-push invalidates it the way
 * it invalidates a native review, because the SHA no longer matches. The gate takes the newest bot
 * review only (a later run that withholds supersedes an earlier approval) and should still require
 * the reviewer's own check green on the head.
 *
 * RESIDUAL, stated not hidden: a comment is forgeable by any other automation that can post as
 * `github-actions[bot]` in this repository. The SHA binding stops replay after a push, and anything
 * but exactly one valid marker holds, but a forged fresh marker would clear. That is why the marker
 * is a signal for automation, never a substitute for the human review this repository's ruleset
 * asks for. `review.mjs` writes the marker; it never reads it back.
 *
 * A native APPROVE carries the marker too (`approvedFooter`), so the gate does not depend on GitHub
 * continuing to refuse.
 */

const MARKER = /<!--\s*cognium-review-verdict:\s*(\{.*?\})\s*-->/g;

/** The marker the reviewer appends to an approval it posts as a comment. */
export function approvalMarker(headSha) {
  return `<!-- cognium-review-verdict: {"event":"APPROVE","sha":"${headSha}"} -->`;
}

/**
 * The footer appended when the approval POST is refused: the human sentence plus the marker
 * the gate reads. Pure, so the unit test pins the exact bytes the gate will parse.
 */
export function refusedFooter(out, headSha) {
  return out
    + '\n_**Approved**, posted as a comment: it could not be recorded as one, because GitHub Actions may not approve here. '
    + `The marker below records it, for this commit only._\n\n${approvalMarker(headSha)}\n`;
}

/**
 * The footer on an approval GitHub ACCEPTED as a native APPROVE: the same one marker.
 *
 * A gate (`readVerdict`) clears only on a marker, and it reads the marker whether the review is a
 * native APPROVE or a comment. If only `refusedFooter` wrote one, the day
 * `can_approve_pull_request_reviews` is enabled the APPROVE would succeed with no marker and every
 * pull request would hold on "the latest review carries no verdict marker". The marker is a
 * property of the reviewer's decision, not of the platform's answer, so both paths write it.
 *
 * Applied to the review text BEFORE any footer: the refused path applies `refusedFooter` to the
 * same un-footered text, so no body ever carries two markers.
 */
export function approvedFooter(out, headSha) {
  return `${out}\n${approvalMarker(headSha)}\n`;
}

/**
 * The refusal GitHub gives an APPROVE from the Actions identity, read from the error `api()`
 * throws (`GitHub POST <path> -> <status>: <body>`).
 *
 * Matched by STATUS and a phrase: a 422 whose text says approving is not permitted /
 * allowed / forbidden / cannot be done. Matching the exact sentence alone ("not permitted to
 * approve") meant a reworded GitHub message would fail as an opaque crash.
 *
 * @returns {'policy' | 'unrecognised' | null} `policy`: the known refusal, record the approval as
 *   a comment; `unrecognised`: GitHub rejected the APPROVE with 422 for some other reason (a stale
 *   commit, a validation error) — fail closed, legibly, and record nothing; `null`: not a 422.
 */
export function approvalRefusal(message) {
  const m = String(message ?? '');
  if (!/ -> 422:/.test(m)) return null;
  return APPROVAL_POLICY.test(m) ? 'policy' : 'unrecognised';
}

const APPROVAL_POLICY = /\b(?:not\s+(?:permitted|allowed|authori[sz]ed)|forbidden|disallowed|prohibited|cannot|can\s?not|can't|unable)\b[^.\n]{0,60}?\bapprov/i;

/** Every marker in a review body, parsed; unparseable ones are kept as null, never skipped. */
export function readMarkers(body) {
  MARKER.lastIndex = 0;
  const out = [];
  let m;
  while ((m = MARKER.exec(body || ''))) {
    try {
      out.push(JSON.parse(m[1]));
    } catch {
      out.push(null);
    }
  }
  return out;
}

/**
 * The reference gate: do the bot's reviews clear this head?
 *
 * @param {Array<{ event: string; body: string }>} botReviews newest first, github-actions[bot] only
 * @param {string} headSha the current head's full SHA
 * @returns {{ clear: boolean; reason: string }}
 */
export function readVerdict(botReviews, headSha) {
  const latest = botReviews[0];
  if (!latest) return { clear: false, reason: 'no review by the reviewer identity' };
  if (latest.event === 'CHANGES_REQUESTED') return { clear: false, reason: 'the latest review requests changes' };
  const markers = readMarkers(latest.body);
  if (markers.length !== 1) {
    return { clear: false, reason: markers.length === 0 ? 'the latest review carries no verdict marker' : 'the latest review carries more than one verdict marker' };
  }
  const [v] = markers;
  if (!v || v.event !== 'APPROVE') return { clear: false, reason: 'the verdict marker is not an approval' };
  if (v.sha !== headSha) return { clear: false, reason: 'the approval is for another commit' };
  return { clear: true, reason: 'approval marker for this head' };
}

/** What happens now and who does it, under every review: a reader should not have to know the process. */
export function nextStep(event) {
  return {
    APPROVE: '**Next:** nothing to fix. A maintainer merges it once the required checks are green on this commit.',
    REQUEST_CHANGES: '**Next, the author:** do what each **Must fix** line says and push to this branch. The push starts a new review. If a line is wrong, say why in a comment.',
    OWNER_DECISION: '**Next, a maintainer:** to accept, comment `Owner decision: accepted, <reason>` and merge once the required checks are green. To refuse, say what should change. **The author:** nothing to do.',
  }[event] ?? '';
}

const LABEL = /^(?:[-*]\s+)?(?:\*\*)?(Must fix|Owner decides|Should fix|Checked|Open)(?::\*\*|\*\*:|:)\s*/i;

/**
 * The review as Markdown: one bullet per labelled line, the label bold whether or not the model wrote
 * it so, then a rule and one paragraph per footer note.
 *
 * THE BLANK LINES ROUND `---` ARE THE POINT. Markdown reads a line of dashes directly under text as
 * "that text is a heading", so a body without them comes out as one large bold heading.
 * Text this has already shaped comes back unchanged: a re-used review (reuse.mjs) is shaped again.
 */
export function reviewBody(text, notes) {
  const lines = text.trim().split('\n').map((l) => l.replace(LABEL, (_, name) => `- **${name[0].toUpperCase()}${name.slice(1).toLowerCase()}:** `));
  return `${lines.join('\n')}\n\n---\n\n${notes.join('\n\n')}\n`;
}
