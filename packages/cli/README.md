# cognium

**The open-source checking engine behind [Cognium Autonomous Loop](https://cognium.net), as one command.**

Deterministic static analysis (SAST) with taint tracking, quality passes and metrics, SBOM, dependency advisories and SARIF 2.1.0 output, for 8 languages: Java, JavaScript/TypeScript, Python, Go, Rust, Bash, HTML, and C# in preview. It runs on your machine, with no network access and no account. `cognium mcp` serves the same engine to your coding agent.

```bash
npm install -g cognium
cognium scan ./src
```

Cognium Autonomous Loop is in early access: [join the waitlist at cognium.net](https://cognium.net/#waitlist). The open-source checking engine runs today.

## Commands

| Command | What it does |
| --- | --- |
| `cognium scan <path>` | security and quality findings; `-f text\|json\|sarif` |
| `cognium metrics <path>` | software quality metrics |
| `cognium sbom <path>` | CycloneDX 1.5 or SPDX 2.3 from your manifests |
| `cognium deps [path]` | known advisories in Maven, Gradle and npm dependencies, from an OSV snapshot (`cognium deps snapshot` fetches one) |
| `cognium deadcode` · `reach` · `entries` · `depcalls` | graph facts: dead code, removal reach, entry points, calls into a Maven artifact |
| `cognium callers` · `callees` | who calls a method, what a method calls, each answer with its tier (MCP `find_callers` / `find_callees`) |
| `cognium recheck` | re-check a code fix against its baseline |
| `cognium passes` | the analysis passes |
| `cognium mcp` | the MCP server over stdio (same as `npx @cognium/mcp-server`) |
| `cognium init` · `version` · `doctor` · `license` | setup and status |

Optional, from the `circle-ir-ai` module (PolyForm-NC, `npm i -g circle-ir-ai`): `secrets`, `bom`, `understand`, `spec-diff`, `analyze-skill`, `quality`, `health`, `generate-spec`, `cluster`, `scan --llm`.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | ran; nothing at or above `--severity` |
| 1 | security findings at or above `--severity` |
| 2 | usage or configuration error |
| 3 | a file was not analysed whole, or a limit cut the scan short (only with `--fail-on-partial`) |

## Partial scans

A project larger than the size ceiling (about 7,000 characters per MB of Node heap; `--max-project-source-chars <n>`, 0 = unlimited) is read in part. The status line then starts with `⚠ Partial scan: 120 of 300 file(s) scanned`, and the JSON report says it in `coverage`: `complete`, `files_found`, `files_read`, `files_analysed` and `reasons`. Read `coverage.complete` before you take "no findings" for clean. `--fail-on-partial` exits 3 for such a scan, or 1 when it has findings.

## Tests and helper scripts

`cognium scan` on a directory reports findings in tests, helper scripts (`scripts/` beside a package manifest, unless anything but documentation, CI, linters, a Makefile or tests names them) and development settings after the others, as `low`. Nothing is dropped: each keeps the severity of its rule as `original_severity`, and passwords and keys keep theirs. `--severity high` leaves the lowered ones out and says how many. `--single-list` reports them like the rest; `--exclude-tests` does not scan tests at all.

## Settings files

`cognium scan --settings-files` also reads YAML, `.env` and build files. It reports passwords and keys written into them, unsafe session and cookie settings, and debug switches. A weak default in a compose or development file is `low`. Not checked yet: Kubernetes, Helm and CI folders, JSON files, private key files and proxy or container files. It is off by default; `*.properties` and `*.plist` are always read. `cognium scan .env --settings-files` reads one file. The names count in the whole path: a project that itself lies under a folder such as `k8s`, `helm` or `tests` has its settings files passed over, `*.properties` included.

Weak random numbers, weak cryptography and passwords in logs are part of a plain scan. `--category security` leaves them out; `--category security,hardening` keeps them.

`deps` has no `--severity`: it exits 1 when at least one advisory matches a dependency, and 0 when none does.
`callers` and `callees` exit 0 whatever they find, since their answers are facts, and 2 for a bad request.

## Limits

- It is static analysis. It reads source code and does not run it, so it cannot see runtime configuration, deployed infrastructure, or flaws in business logic and authorization that leave no source-to-sink path.
- `deps` matches against the OSV snapshot you give it; it does not fetch one unless you run `deps snapshot`.
- C#/.NET is in preview.
- `--file-timeout-ms` and `--cross-file-budget-ms` measure wall-clock time, so with either one set the results depend on host load and can differ between identical runs. For reproducible or CI-gated scans, leave both at their default of 0; output is then deterministic.
- Benchmark figures, each with its engine version and mode: [cogniumhq/sast-benchmarks](https://github.com/cogniumhq/sast-benchmarks).

## Migrating from cognium-dev and cognium-ai

`npm i -g cognium` replaces `cognium-dev` and the `cognium-ai` command line.
Base commands need only `circle-ir` (MIT) and run offline. The AI commands
come from the optional `circle-ir-ai` module (PolyForm-NC):
`npm i -g circle-ir-ai` next to `cognium`.

### From `cognium-dev` 4.x

| cognium-dev 4.25.0 | cognium 5.0.0 |
| --- | --- |
| `cognium-dev scan <path> [flags]` | `cognium scan [path] [flags]` — every flag kept (`-l`, `-f`, `-o`, `-q`, `--severity`, `--category`, `--exclude-cwe`, `--exclude-tests`, `--file-timeout-ms`, …); `[path]` defaults to `.`; adds `--fail-on-partial` and `--allow-empty` |
| `cognium-dev metrics <path>` | `cognium metrics <path>` |
| `cognium-dev sbom <path>` | `cognium sbom <path>` |
| `cognium-dev deadcode` / `reach` / `entries` / `depcalls` | same names, same flags; since 5.1, `-f json` of `deadcode` / `reach` / `depcalls` is the MCP tool's answer (`projectRoot`, …) |
| `cognium-dev recheck` | `cognium recheck` |
| `cognium-dev list-passes [cat]` | `cognium passes [cat]` (`list-passes` is an alias in 5.x) |
| `cognium-dev init` | `cognium init` |
| `cognium-dev version` / `--version` | `cognium version` / `--version` (also prints circle-ir, the server, modules, licence state) |
| — | `cognium doctor`, `cognium mcp`, `cognium deps`, `cognium license` (new) |
| SARIF `tool.driver.name: cognium-dev` | `cognium` |
| An unknown option: exit 2 | the same; an unknown command is also exit 2 |
| Nothing to scan: exit 0 | exit 2 unless `--allow-empty` |
| `recheck` exit codes 1 and 3 | unchanged (`recheck` keeps its own codes) |
| `scan` exit 1 on security findings only | unchanged |
| GitHub Action `uses: cogniumhq/cognium-dev/packages/cli@…` | the same path keeps working; it installs `cognium` from its next release |

### From `cognium-ai`

| cognium-ai | cognium 5.0.0 |
| --- | --- |
| `cognium-ai <path>` (default action) | removed; use `cognium scan <path>` |
| `cognium-ai scan` (LLM on by default) | `cognium scan` is static; `cognium scan --llm [--llm-verify]` with the module and an endpoint or licence token |
| `cognium-ai scan --no-llm` / `--tier static` | `cognium scan` |
| `cognium-ai dead-code` | `cognium deadcode` (the circle-ir implementation) |
| `cognium-ai metrics` | `cognium metrics` |
| `cognium-ai secrets` | `cognium secrets` (module) |
| `cognium-ai quality` / `health` | `cognium quality` / `health` (module): findings only, no score |
| `cognium-ai understand` / `spec-diff` / `analyze-skill` | the same names (module) |
| `cognium-ai generate-spec` / `cluster` | the same names (module; model-backed, by flag) |
| `cognium-ai trust` / `compare` | removed (they returned the score the plan removes) |
| `cognium-ai benchmark` / `analyze-llm-log` | removed from the CLI; repository scripts in cognium-ai |
| `cognium-ai grid` / `blast-radius` / `selectors` | the module's decision (not in the 5.0 tree of the plan) |
| `cognium-ai init` / `doctor` / `version` | `cognium init` / `doctor` / `version` |
| `-c/--config <file>` | `-p/--profile <file>` |
| `--profile <shape/env>` | `--project-profile <shape/env>` |
| `-e/--exit-code` | dropped: the exit code is always the contract |
| `--tier static\|enriched\|all` | dropped: static is the default, `--llm` turns enrichment on |
| `--llm-*` model flags, `--all-paths`, product-scope and cache flags | the module's commands only |
| `--max-files` | no equivalent |

### From `@cognium-ai/mcp-server`

Deprecated: use `@cognium/mcp-server`, or `cognium mcp`.

The same tables ship in the package as [MIGRATION.md](MIGRATION.md).

MIT © [Cognium Labs](https://cognium.net)
