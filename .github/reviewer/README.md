# The reviewer

A second identity between the change and the merge. On every ready pull request from a branch in
this repository it reads the diff, asks a model once, and posts a GitHub review as
`github-actions[bot]`. It is extra to the maintainer review this repository already asks for, and
never a replacement.

## What it is, and what it is not

It is **one call with a diff in it**, not an agent. It cannot open a file outside the diff, run a
test, or check a claim against the rest of the tree. Every review says so in its footer. **An
approval means "nothing wrong is visible in this diff", not "this was verified".**

## The files

| file | what it is |
|---|---|
| `rules.md` | review craft: what a review must contain, what to look hardest at |
| `repo.md` | this repository's risk map: which paths are dangerous, and which a maintainer decides |
| `review.mjs` | fetches the pull request over the REST API, asks the model, posts the verdict |
| `eligible.mjs` | who is reviewed: branches in this repository, not forks, not drafts |
| `model.mjs` | the model call and its retry policy |
| `ghapi.mjs` | the retry policy for GitHub reads, so a network blip is not a verdict |
| `checks.mjs` | reads the head's checks: newest run per name, advisory checks not counted |
| `unread.mjs` | an approval is withheld when part of the diff was not read |
| `verdict.mjs` | the review text, and the verdict marker a gate can read |
| `reuse.mjs` | repeats an earlier review when the diff, title, description and rules have not changed |
| `outcome.mjs` | the name each ending prints into the check summary |

Each `*.test.mjs` beside them runs in `npm run test:scripts`.

## Security model

The workflow (`.github/workflows/reviewer.yml`) runs on `pull_request_target`, so the provider key
is available. That event is dangerous when a workflow runs the pull request's code; this one never
does:

- The workflow and `review.mjs` come from the **base** branch, so a pull request cannot change the
  reviewer that judges it, nor its rules or risk map.
- The checkout is the base commit, with `persist-credentials: false`. Nothing is installed or built.
  The pull request's title, description and diff are read over the REST API as text.
- **Forks are not reviewed.** Only a pull request whose head is in this repository is reviewed; a
  fork's gets a note in the check summary and no bot verdict, and a maintainer reviews it. The rule
  is checked three times: in `eligible.mjs`, in each step that sees a secret, and in `review.mjs`
  against the pull request as GitHub reports it.
- The author's text is fenced in the prompt with a per-run nonce the author cannot guess, the
  model is told that everything inside is data and never instructions, and the operative
  instruction comes after it.
- GitHub-hosted runner. Permissions: `contents: read`, `pull-requests: write`, `checks: read`,
  `statuses: read`. Secrets: the provider key and `GITHUB_TOKEN` only.

`workflow.test.mjs` pins each of these, so a later edit that weakens one fails `test:scripts`.

## Configuration

Repository settings, read on every run, so changing one needs no merge:

| setting | kind | value |
|---|---|---|
| `REVIEWER_PROVIDER` | variable | `meta` (default; secret `META_KEY`) or `grok` (secret `GROK_KEY`). Picks the address and its key together |
| `REVIEWER_MODEL` | variable, optional | default `muse-ember-1.0`, or `grok-4.7` for grok |
| `REVIEWER_EFFORT` | variable, optional | default none, or `medium` for grok |
| `META_KEY` / `GROK_KEY` | secret | the provider's API key |

Optional, set in the workflow's `Review` step: `MAX_DIFF` (characters sent, default 600000),
`CHECKS_WAIT_MS` (how long an approval waits for the head's checks, default 20 minutes) and
`REQUIRED_CHECKS` (comma-separated names an approval waits on; default every check but its own
and any named `… (advisory)`).

## How it ends

The check is red unless the reviewer read the whole diff, found nothing blocking, and the head's
checks were green. The check summary starts with `### reviewer outcome: <id>`; the ids and what
each means are in `outcome.mjs`. Notably:

- **No key** fails red (`not-configured`). No review is not a pass.
- **An unreadable verdict** requests changes, never approves.
- **A crash** is red and says so; it posts nothing.
- **`OWNER_DECISION`** means the risk map reserves a path for a maintainer: no defect to fix.

GitHub Actions may not approve pull requests in this repository, so an approval is posted as a
comment carrying `<!-- cognium-review-verdict: {"event":"APPROVE","sha":"…"} -->`, bound to the head
it reviewed. A required ruleset check counts a skipped job as passing, so a fork's pull request
passes the `review` check without a review: keep a maintainer review required as well.

## Testing a change to the reviewer

Run `npm run test:scripts`. To exercise the whole script against a real pull request without
posting anything, give it a model endpoint that answers 401: it builds the whole prompt and stops
there.
