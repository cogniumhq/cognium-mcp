# Changelog

All notable changes to `cognium` (the one CLI) are documented here. The
format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the
project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Versions 1.x of the npm name `cognium` were a different, older scanner
(last 1.8.3, May 2026) and are deprecated. 5.0.0 replaces them, `cognium-dev`
and the `cognium-ai` command line.

## [Unreleased]

### Added

- `scan --settings-files` also hands YAML files, `.env` files and build files
  (`pom.xml`, `build.gradle`, `package.json`, …) to the engine. It reports
  passwords and keys written into them, session and cookie settings and debug
  switches, and uses the build files to drop findings a newer Spring version
  rules out. Off by default: without it a scan reads `*.properties` and
  `*.plist` only, as before. A settings file that is over 1 MB or cannot be read
  is reported as not analysed. The engine passes over Kubernetes, Helm and CI
  folders, examples and translations; `scan -v` counts those files as skipped.

## [5.4.0] - 2026-12-30

Tested against `circle-ir` **4.34.0**, `@cognium/mcp-server` **1.3.0** and
`@cognium/project-profile-detect` **1.1.3** (all exact). The `circle-ir` pin
moves from 4.32.0 to 4.34.0, two minors: an optional `circle-ir-ai` module
built on 4.32 (4.62.0 to 4.64.0) is refused at load; install 4.65.0 or later.
No command, flag or output-format changes from the engine; those listed below are
the CLI's own.
circle-ir 4.33 and 4.34 change analysis results, so scan results can differ.
JS/TS, Java, Python and Go report more flows: values built in loops, arguments
on a row below their call, a raw value beside a checked or sanitized one, and
route handlers whose registration is not in the scan. Many false positives are
gone: JSON answers read as pages, redirects inside the site, SQLAlchemy
statements, `safe_join` paths, `nosql_injection` in projects that only use an
SQL database, and secret-manager references or example values under a credential
name in config files. A weak default password in a compose, dev or CI file is
`low` instead of `high`. Scans of long, minified or one-line JS/TS files finish
in seconds, and a file that starts with an empty line no longer hangs the scan.
See the circle-ir changelog.
Known issue: `res.send(fs.readFileSync(path.join(dir, path.basename(x))))` written
on one row is reported as `path_traversal` although `basename` makes it safe
(cogniumhq/cognium-dev#2005).

### Added

- The JSON report of `scan` has a `coverage` object: `complete`, `files_found`,
  `files_read`, `files_analysed`, and `reasons` when the scan is not complete.
- `scan --single-list` reports findings in tests, helper scripts and development
  settings like the others, as 5.3.2 does.

### Changed

- **`scan` on a directory lists findings in tests, helper scripts and development
  settings after the others, and shows them as `low`.** No finding is dropped.
  Passwords and keys keep their severity, and so does a flow that starts in the
  product. A script counts as a helper when it is in `scripts/` or `script/`
  beside a package manifest and nothing in the project names it except
  documentation, CI files, linters, a Makefile, tests, other helpers and the
  `package.json` scripts that only developers run. Code in a `test/` folder that
  is part of a web address (`app/api/test/route.ts`) is product. A file given as the scan path is judged as before.
  JSON and SARIF findings carry `area` (`test`, `helper-script` or
  `dev-settings`) and the severity of their rule (`original_severity`, in SARIF
  `originalSeverity`); the JSON `summary` counts them in `outsideProduct`.

  **Consumer impact:** `scan --severity high` leaves these findings out and no
  longer exits 1 for them; it says how many on stderr and in
  `summary.outsideProductHidden`. Without `--severity`, security findings in
  tests still exit 1. Pass `--single-list` for the old behaviour. A SARIF rule
  keeps its own `security-severity`, so a viewer that ranks by rule, such as
  GitHub code scanning, still shows that rank.

### Fixed

- `scan --exclude-tests` leaves out three more kinds of test file: `.test` and
  `.spec` files with the endings `.mjs`, `.cjs`, `.mts` and `.cts`; Rust
  `tests.rs`; and C# files in a folder whose name ends in `Tests` without a dot
  before it (`LinqTests/Bugs/Regression.cs`). (cogniumhq/cognium-dev#1992)
- `scan --exclude-tests` on a directory looks only at the path below that
  directory. A checkout in `/work/tests/app` was left out as a whole. This also
  means that `scan tests --exclude-tests` now scans the folder it is given.
- A scan gives the same findings on a busy and on an idle machine: the
  cross-file phase has no time limit unless `--cross-file-budget-ms` sets one.
  The default was 5 minutes, and a scan that passed it returned part of the
  findings. A very large project can now take longer. The re-check of a
  `--changed` or `--baseline` run and the analysis for module commands have no
  limit either.
  (cogniumhq/cognium-dev#1993)
- `scan --fail-on-partial` also exits 3 when a limit cut the scan short: the
  cross-file budget or the project size ceiling. A JSON or SARIF scan cut by
  either one now says so on stderr too.
- A scan cut short by the project size ceiling or the cross-file budget no longer
  ends its status line with a green tick. It shows a warning and, at the ceiling,
  `Partial scan: 120 of 300 file(s) scanned`.
- Text from a project's own files is escaped before it is printed, as file names
  already are: the coordinates in `scan --project-profile-explain`, the note on a
  suppression that matched nothing, the names in the text reports of `deadcode`,
  `reach` and `depcalls`, the matches in `deps`, and error messages that quote a
  config value or a file path. A control character shows as `\x1b`. The error for
  a config file that is not valid JSON (also in `doctor`) is now one line. JSON
  and SARIF output is unchanged.

## [5.3.2] - 2026-12-27

Tested against `circle-ir` **4.32.0**, `@cognium/mcp-server` **1.2.2** and
`@cognium/project-profile-detect` **1.1.3** (all exact). The `circle-ir` pin
moves from 4.30.2 to 4.32.0, two minors: an optional `circle-ir-ai` module
built on 4.30 (4.60.x, 4.61.0) is refused at load; install 4.62.0 or later.
No command, flag or output-format changes from the engine.
circle-ir 4.31 and 4.32 change analysis results, so scan results can differ:
new rules `hardcoded-credential-value`, `predictable-secret`,
`dom-unescaped-html`, `jwt-missing-expiry`, `plaintext-password-encoder` and
`info-disclosure-stacktrace`; `sensitive-data-in-log` covers Java, Python and
Go; JS/TS and Python find more flows through text built in steps, arrays and
destructured request objects; and several false positives are gone in JS/TS,
Python, Java and C#. circle-ir 4.32 adds to that: a check on one JS/TS value no
longer hides another value in the same call, and Python redirects are reported
when the request can choose the host or the project replaces `url_for`.
`require-entry-path` now also applies to `taint_paths`, so
a flow in a method no entry point reaches can drop out of a project scan. See
the circle-ir changelog.

### Changed

- The scan passes the engine the names Python modules import from the project's
  own files, and the files where a star import replaces `url_for` or `reverse`,
  so `xml-entity-expansion` and `open_redirect` give the same answer with one
  thread or several.

### Fixed

- `cognium deps snapshot --ecosystem <list>` is honoured: `npm` downloads only
  the npm snapshot, and an unknown name (`nosuch`, `maven,nosuch`) is a usage
  error (exit 2, stderr names it and says `maven,npm` is expected) before
  anything is downloaded. It used to ignore the option (#146).
- `cognium deps --ecosystem ""` (or `,`) is a usage error: a message on stderr
  saying `maven,npm` is expected, nothing on stdout, exit code 2. It used to
  check no dependency and exit 0 (#144).
- `cognium deps` in the text format printed `?` instead of the advisory id on
  every match. It now prints the id (`advisory.id`). The `-f json` output and
  the exit codes are unchanged (#141).

## [5.3.1] - 2026-12-24

Tested against `circle-ir` **4.30.2**, `@cognium/mcp-server` **1.2.1** and
`@cognium/project-profile-detect` **1.1.3** (all exact). The `circle-ir` pin
moves from 4.29.0 to 4.30.2, a new minor: an optional `circle-ir-ai` module
built on 4.29 (4.59.x and earlier) is refused at load; install 4.60.0 or later.
No command, flag or output-format changes. circle-ir 4.30 caps `env_input`
findings by sink, drops Java proximity-only pairings and fixes several Java,
JS/TS and C# results (see the circle-ir changelog), so scan results can differ.

## [5.3.0] - 2026-12-23

Tested against `circle-ir` **4.29.0**, `@cognium/mcp-server` **1.2.0** and
`@cognium/project-profile-detect` **1.1.3** (all exact). The `circle-ir` pin
moves from 4.28.0 to 4.29.0, a new minor: an optional `circle-ir-ai` module
built on 4.28 (4.58.x and earlier) is refused at load; install 4.59.0 or later.
A minor because `cognium mcp` serves the server's new `diff_stable_ids` tool.
circle-ir 4.29.0 fixes several false positives and adds `path_kind` to findings
(see the circle-ir changelog), so scan results can differ.

### Fixed

- The `→ Fix:` advice in text output names the finding's own ecosystem's APIs
  (#89). A JavaScript or TypeScript `command_injection` finding is told to use
  `execFile()`/`spawn()` with an argument array and no shell, Python
  `subprocess.run([...])` with `shell=False`, Go `exec.Command` with separate
  arguments; Java keeps `ProcessBuilder`. `sql_injection`, `xxe`,
  `deserialization` and `weak_random`, which also named Java APIs, follow the
  same rule. Any other language gets ecosystem-neutral wording. The language
  comes from the file extension (for a cross-file path, the sink's file). A
  finding's own `fix` still takes precedence; JSON and SARIF are unchanged.

## [5.2.1] - 2026-12-20

Tested against `circle-ir` **4.28.0**, `@cognium/mcp-server` **1.1.5** and
`@cognium/project-profile-detect` **1.1.3** (all exact). The `circle-ir` pin
moves from 4.27.0 to 4.28.0, a new minor: an optional `circle-ir-ai` module
built on 4.27 (4.55.x and earlier) is refused at load; install the one built on
4.28. circle-ir 4.28.0 adds the CWE-307 login rate-limit rule and fixes several
false positives (see the circle-ir changelog), so scan results can differ.

### Changed

- A file with a line over 10,000 characters (including a one-line minified
  file) is reported `partial` in the per-file status, with the reason, instead
  of `whole`: circle-ir blanks such a line before parsing, and 4.28.0 now says so
  (cognium-dev#1628).

## [5.2.0] - 2026-12-11

Tested against `circle-ir` **4.27.0**, `@cognium/mcp-server` **1.1.4** and
`@cognium/project-profile-detect` **1.1.3** (all exact). The `circle-ir` pin
moves from 4.26.3 to 4.27.0, a new minor: an optional `circle-ir-ai` module
built on 4.26 (4.52.0 and earlier) is refused at load; install the one built
on 4.27. circle-ir 4.27.0 adds config-file secret findings and noisy-rule
gates and fixes several false positives (see the circle-ir changelog), so
scan results can differ. A minor release because of the `hardening` category
and exit-code change below.

### Changed

- `scan --category security` no longer reports the `hardening` rules, a new category for real checks that are not source-to-sink attacker flows: log injection (CWE-117), CRLF (CWE-113), external taint escape, trust boundary, cache poisoning, weak hash, crypto and random, insecure cookie, password handling (weak hash, encoding, plaintext storage, cleartext transport), sensitive data in logs, the framing headers (`missing-x-frame-options`, `x-frame-options-allow-from`, `missing-csp-frame-ancestors`, `xfo-csp-mismatch`), `cors-wildcard-origin`, `cors-http-origin`, `cache-no-vary` and the `html-*` rules. `--category security,hardening` reports them again, and `--category hardening` reports only them. The CSRF rules and `cors-reflected-origin` and `cors-null-origin` stay in `security`.
  - **Exit code.** Exit code 1 counts only the security and hardening findings (and cross-file taint paths) that are reported; reliability, performance and other quality findings never set it. So `scan --category security` now exits 0 where it used to exit 1 when only these rules had findings. To get the old behaviour back, use `--category security,hardening` (or no `--category`).
  - **Unchanged:** a scan without `--category` reports every finding as before, and JSON and SARIF findings keep category `security` and their rule ids. `circle-ir` is not changed; this is a filter in the CLI. The MCP server's `scan` tool is not changed.
  - **Config files.** A `categories` list in `cognium.config.json` that names `security` also selects `hardening`, so existing configs report what they did before; `--category` on the command line overrides it. `cognium init` now writes `hardening` in `categories`.
  - **Unknown categories.** A name in `--category`, or in the `categories` list of `cognium.config.json`, that is not a valid category now exits 2 and prints the valid names. It used to filter out every finding and exit 0. An empty `--category ''` is an error too.
  - `cognium passes hardening` lists the passes behind the category, and `cognium passes` and `cognium passes security` list them under `HARDENING`, not `SECURITY` (and `passes --json` gives them the category `hardening`). The `html-*` rules are not in the pass registry, so the list does not show them. A category with no passes prints the valid category names.

### Added

- `entries --facts-arrow <dir>` writes `facts@2` for TypeScript and JavaScript trees as well as Java (circle-ir's `tsGraphFact2Set`): one Arrow IPC file per relation plus `manifest.json`, with `source` `ts-call-edges@0.1`. The `imports` relation is empty for these trees, since the TypeScript graph keeps module imports as module-to-module edges. Python and Go are refused with exit 2 and a message naming the missing fact builder, and so is `--facts-scheme facts@1` on a non-Java tree.

## [5.1.2] - 2026-12-08

Tested against `circle-ir` **4.26.3**, `@cognium/mcp-server` **1.1.3** and
`@cognium/project-profile-detect` **1.1.3** (all exact).

### Changed

- `circle-ir` 4.26.1 → 4.26.3: analysis fixes (taint, entry points, dead code, SBOM Maven versions), so scan results can differ; see the circle-ir changelog.
- `@cognium/mcp-server` 1.1.1 → 1.1.3: `scan` rejects a finding rule_id in `disabledPasses` instead of ignoring it (see its changelog's Consumer Impact).
- `@cognium/project-profile-detect` 1.1.2 → 1.1.3: each Maven module's shape follows its own `<packaging>`.
- `recheck` refuses when no changed file resolves under the scanned root (#90).
- `--file-timeout-ms` and `--cross-file-budget-ms` are wall-clock, so a scan with either one set can change between identical runs when the host is busy. Reproducible or CI-gated scans should leave both at 0.

## [5.1.1] - 2026-12-01

Tested against `circle-ir` **4.26.1** and `@cognium/mcp-server` **1.1.1**
(both exact). Ships the server release that names `cognium` in its package
description and adds the `cognium-mcp-server` command; no CLI behavior changes.

## [5.1.0] - unreleased

**One answer between the CLI and MCP.** Tested against `circle-ir` **4.26.1** and `@cognium/mcp-server`
**1.1.0** (both exact), the circle-ir pin 5.0.2 shipped.

### Changed

- **`deadcode`, `reach` and `depcalls` with `-f json` print the MCP tool's
  answer, byte for byte**: `find_dead_code`, `removal_reach` and
  `dependency_calls`, computed by the server's own handlers (one
  implementation, on one pin). This replaces the cognium-dev JSON shapes the
  5.0 notes recorded as a gap: `root` is now `projectRoot` (`reach`: `base` /
  `baseRef` are now `baselineRoot`), and the JSON gains the tool's `decision`
  per fact, `decisions`, `entrySet`, `scope`, `truncated` and `provenance`;
  `deadcode` lists only the facts asked for (`--verdicts`, default
  `dead,may-be-live`, now passed as the tool's `verdicts`) and no longer
  echoes `verdicts`. `depcalls -f json` is `@cognium/code-facts`'
  `dependency-calls` answer in the tool's envelope (`facts`, `counts`,
  `totalCalls`). The flags map one to one onto the tool's inputs (table in
  `src/engine/graph-one-answer.ts`). Text and SARIF output are unchanged.
- `reach --base <git ref>` still exports the ref to a temporary directory;
  the JSON's `baselineRoot` is that directory, as the tool reports it.
- Lists are not cut by default on the CLI (an MCP client gets 500 by
  default, at most 5,000): a file on disk is not a model's context window.

### Added

- **`cognium callers [path]` and `cognium callees [path]`**: who calls a
  method and what a method calls, as MCP `find_callers` / `find_callees`
  answer it (Java, TypeScript / JavaScript, Python, Go, Rust, Bash, HTML).
  `--symbol <fqn>` or `--site <file>:<line>:<method>`, `--language`,
  `--tiers exact,polymorphic,inferred`, `--limit` (at most 1000), `-f text|json`,
  `-o`. `-f json` is the tool's JSON text; every answer has its tier, every
  unresolved site its reason, and `scope` says what was searched. Exit 0
  whatever they find, 2 for a bad request.
- **`--limit <n>`** on `deadcode`, `reach` and `depcalls` (with `-f json`):
  the tool's `limit`.
- **`ctx.analysis.stats()`** (module contract 1.1, additive): how many
  analyses a run computed and how many `project()` calls reused one. One
  analysis per root per run is shared by every module command and by
  `scan --llm`. The circle-ir-ai side, its commands reading `ctx.analysis`
  instead of parsing again, ships in a circle-ir-ai release; until then it
  lists them in its module's `gaps`.
- CI: the "one answer" gate compares `deadcode` / `reach` / `depcalls -f json`
  with the MCP tool's text byte for byte, and `callers` / `callees` with the
  tool's answer (all but the engine's `timing` and the per-process
  `cacheHit`); `depcalls` reads a local jar fixture (no network). The
  no-egress gate covers the new paths.

## [5.0.2] - 2026-12-01 (unpublished)

Tested against `circle-ir` **4.26.1** and `@cognium/mcp-server` **1.0.2** (both exact). No command or flag changes; scan results follow circle-ir 4.26.1.

### Fixed

- **`circle-ir` pin 4.26.0 → 4.26.1** (exact) and `@cognium/mcp-server` 1.0.1 → 1.0.2. circle-ir 4.26.1 no longer reports a key part of a multi-part cache port as the cached value (`cache_poisoning`, cogniumhq/cognium-dev#1509), and carries the other fixes listed in its changelog (JS/TS D1 write results and `log_injection`, Java `Html` classes, Java `var` initializer types, Java `ProcessBuilder` source attribution).

## [5.0.1] - 2026-11-30 (unpublished)

Tested against `circle-ir` **4.26.0** and `@cognium/mcp-server` **1.0.1** (both exact). No command or flag changes; Python `log_injection` results follow circle-ir 4.26.0.

### Changed

- **`circle-ir` pin 4.25.0 → 4.26.0** (exact) and `@cognium/mcp-server` 1.0.0 → 1.0.1. circle-ir 4.26.0 keeps raw values in the Python log value-shape check (cogniumhq/cognium-dev#1508).

## [5.0.0] - 2026-11-28 (unpublished)

Tested against `circle-ir` **4.25.0** and `@cognium/mcp-server` **1.0.0**
(both exact). Ported from `cognium-dev` `packages/cli` at the
`cognium-dev-v4.24.0` tag (`e5d75f6`, cogniumhq/cognium-dev #1466), then
brought up to `cognium-dev` 4.25.0 (published 29 Nov 2026; see "From
cognium-dev 4.25.0" below): the scan, metrics, SBOM, graph-fact and recheck
code is that release's, so a behaviour difference against cognium-dev 4.25.0
is a contract change listed below, not a port accident. Every command and flag
of `cognium-dev` 4.25.0 and of `cognium-ai`, and what each became:
[MIGRATION.md](MIGRATION.md).

### From cognium-dev 4.25.0

The CLI changes cognium-dev made after the 4.24.0 tag, carried into 5.0.0 so
`cognium` is not behind the release it replaces:

- **`--include-speculative`** reports the speculative rules (circle-ir
  `includeSpeculative`): pass findings marked `confidence: 'medium'`/`'low'`
  and flows tagged `speculative`, such as Flask IDOR (CWE-639). Off by
  default; in a project scan it also works out the models the project gives an
  owner (`pythonOwnedModels`).
- **New sink types from circle-ir 4.25:** `idor` (CWE-639, medium),
  `template_injection` (CWE-1336, critical) and `improper_type_validation`
  (CWE-1287, low), with their help text.
- **Taint findings name their source and steps.** JSON carries `source`
  (`{ file, line }`) and, when the flow records them, `steps`; SARIF carries
  them as `codeFlows`. Pass findings that follow the value themselves carry
  their trace the same way. Messages are unchanged.
- **A JSX `href` in a project on React 19 or later is reported at `low`**,
  with a note, when circle-ir tags the flow `react-19:javascript-url-blocked`.
- **A Java path-traversal finding from the tool's own arguments says so**
  (`tool-arguments:local-input`); it stays at its severity, and at equal
  severity a sink keeps the finding that is not from the tool's arguments.
- **Vue single-file components (`.vue`)** are scanned; `--language vue`
  selects them.
- **Skipped files are reported.** Files the walk finds but no analyser
  handles are counted by extension in the JSON summary
  (`unsupportedFiles`, `unsupportedFilesByExtension`), in the SARIF run, on
  stderr when nothing is scanned, and with `--verbose`.
- JS/TS ORM evidence (`jsOrmEvidence`) is worked out once for a project scan,
  as cognium-dev 4.25.0 does.

Tests ported with it: `tool-arguments`, `vue-scan`, `include-speculative`,
`include-speculative-query-cast`, `scan-report` (its empty-scan cases pass
`--allow-empty`, since nothing to scan exits 2 in 5.0) and
`sarif-conformance`, plus the new formatter cases.

### Added

- **One parser, commander.** An unknown command or flag is a usage error
  (exit 2) for every command. `--help` on every command.
- **`cognium mcp`**: the MCP server over stdio, the same server and the same
  `tools/list` as `npx @cognium/mcp-server`.
- **`cognium deps [path]`**: known advisories in Maven, Gradle and npm
  dependencies against an OSV snapshot. It runs the server's
  `analyze_dependencies` handler, so the JSON is that tool's answer.
  **`cognium deps snapshot`** downloads the snapshot; it is the one base
  command that uses the network, and it says so on stderr.
- **`cognium license set <token>` / `show`.** 5.0.0 ships without the
  production verification key, so a well-formed token reads `no-key` until a
  5.x minor adds it.
- **`cognium doctor`**: Node, the parsers, the config file, modules and the
  licence state. It opens no connection.
- **`cognium version`** (and `--version`) prints the cognium, circle-ir,
  server and module versions and the licence state; `--json` too.
- **Optional AI commands** from `circle-ir-ai/cli` (PolyForm-NC), loaded only
  when installed on the same `circle-ir` minor: `secrets`, `bom`,
  `understand`, `spec-diff`, `analyze-skill`, `quality`, `health`,
  `generate-spec`, `cluster`, and `scan --llm [--llm-verify]`. Without the
  module each prints one line naming the install and exits 2. The seam is
  `cognium/module-contract` (`CommandModule`).
- **Per-file status** in `scan -f json`: `files[]` with `status`
  (`whole` · `partial` · `failed`, with `reason` and `line`) and
  `summary.partialFiles`. SARIF already carried these as
  `invocations[].toolExecutionNotifications`.
- **`--fail-on-partial`** on `scan`: exit 3 when a file was not analysed
  whole and no security finding already set exit 1.
- `THIRD_PARTY_NOTICES.md`, generated at build: every runtime dependency and
  each `circle-ir` grammar wasm with its size and SHA-256.

### Changed (from cognium-dev 4.24.0)

- The binary is `cognium`; the SARIF `tool.driver.name` is `cognium` (was
  `cognium-dev`), `cognium deadcode` / `cognium reach` likewise. GitHub code
  scanning files results by tool name, so the first 5.0 upload starts a new
  series.
- `list-passes` is now `passes` (`list-passes` stays as an alias for 5.x).
- `circle-ir` is a normal dependency, not bundled into one file; the
  standalone binary build is not part of 5.0.0.

### Not in 5.0.0 (recorded gaps)

- `callers` / `callees` come in 5.1 (done in 5.1.0).
- One answer is checked in CI for `scan` (the finding set) and `deps`
  (by construction). `deadcode`, `reach` and `depcalls` keep the cognium-dev
  JSON shapes, which differ from the MCP tools' (`root` vs `projectRoot`, the
  `verdicts` filter, MCP's extra `decisions` / `entrySet`); making them one is
  5.1 work (done in 5.1.0).
- A syntax error inside an HTML `<script>` reads `whole`: circle-ir 4.24 does
  not report parse errors from embedded scripts yet.
- The OWASP BenchmarkJava `tp_loss=0` comparison against cognium-dev 4.24.0
  is a release step, not a CI job: see RELEASING.md.
