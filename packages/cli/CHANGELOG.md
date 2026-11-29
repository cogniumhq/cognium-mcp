# Changelog

All notable changes to `cognium` (the one CLI) are documented here. The
format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the
project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

Versions 1.x of the npm name `cognium` were a different, older scanner
(last 1.8.3, May 2026) and are deprecated. 5.0.0 replaces them, `cognium-dev`
and the `cognium-ai` command line.

## [Unreleased]

## [5.0.0] - 2026-11-28 (unpublished)

Tested against `circle-ir` **4.25.0** and `@cognium/mcp-server` **0.10.0**
(both exact). Ported from `cognium-dev` `packages/cli` at the
`cognium-dev-v4.24.0` tag (`e5d75f6`, cogniumhq/cognium-dev #1466): the
scan, metrics, SBOM, graph-fact and recheck code is that release's, so a
behaviour difference against cognium-dev 4.24.0 is a contract change listed
below, not a port accident. Every command and flag of `cognium-dev` 4.24.0
and of `cognium-ai`, and what each became: [MIGRATION.md](MIGRATION.md).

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

- `callers` / `callees` come in 5.1.
- One answer is checked in CI for `scan` (the finding set) and `deps`
  (by construction). `deadcode`, `reach` and `depcalls` keep the cognium-dev
  JSON shapes, which differ from the MCP tools' (`root` vs `projectRoot`, the
  `verdicts` filter, MCP's extra `decisions` / `entrySet`); making them one is
  5.1 work.
- A syntax error inside an HTML `<script>` reads `whole`: circle-ir 4.24 does
  not report parse errors from embedded scripts yet.
- The OWASP BenchmarkJava `tp_loss=0` comparison against cognium-dev 4.24.0
  is a release step, not a CI job: see RELEASING.md.
