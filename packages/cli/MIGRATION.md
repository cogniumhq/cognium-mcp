# Moving to `cognium` 5

`npm i -g cognium` replaces `cognium-dev` and the `cognium-ai` command line.
Base commands need only `circle-ir` (MIT) and run offline. The AI commands
come from the optional `circle-ir-ai` module (PolyForm-NC):
`npm i -g circle-ir-ai` next to `cognium`.

## From `cognium-dev` 4.x

| cognium-dev 4.25.0 | cognium 5.0.0 |
| --- | --- |
| `cognium-dev scan <path> [flags]` | `cognium scan [path] [flags]` — every flag kept (`-l`, `-f`, `-o`, `-q`, `--severity`, `--category`, `--exclude-cwe`, `--exclude-tests`, `--file-timeout-ms`, `--include-speculative`, `-l vue`, …); `[path]` defaults to `.`; adds `--fail-on-partial` and `--allow-empty` |
| `cognium-dev metrics <path>` | `cognium metrics <path>` |
| `cognium-dev sbom <path>` | `cognium sbom <path>` |
| `cognium-dev deadcode` / `reach` / `entries` / `depcalls` | same names, same flags; since 5.1, `-f json` of `deadcode` / `reach` / `depcalls` is the MCP tool's answer (`root` → `projectRoot`; see CHANGELOG 5.1.0) |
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

## From `cognium-ai`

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

## From `@cognium-ai/mcp-server`

Deprecated: use `@cognium/mcp-server`, or `cognium mcp`.

