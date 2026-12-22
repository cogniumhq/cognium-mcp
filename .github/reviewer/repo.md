# cognium-mcp — the risk map

**The only part of the reviewer that is about this repository.** `rules.md` beside it is review
craft; this file says which paths are dangerous here, what goes wrong here, and who decides. Keep it
short — a map nobody can hold in their head gets ignored.

This repository is **public** and publishes to npm: `@cognium/mcp-server`, the `cognium` CLI, and
the `cognium-dev` editor plugin. A maintainer is a member of the code owners in
`.github/CODEOWNERS`.

## Depth follows the layer, not the line count

| path | a mistake costs | how to review |
|---|---|---|
| `packages/mcp-server/src/tools/`, `resources/` | every MCP client's contract | **deep** — a removed or renamed tool, or a changed schema, is a major version (CONTRIBUTING) |
| `packages/mcp-server/src/roots.ts`, `params-guard.ts` | what the server may read on a developer's machine | **deep** — path confinement must fail closed; a `..`, a symlink or an absolute path must not escape the allowed roots |
| `packages/mcp-server/src/modules.ts`, `enablement.ts`, `licence.ts` | which optional module loads, and in which state | **deep** — a module on another `circle-ir` minor must be refused, and the floor must still serve |
| `packages/cli/src/` | exit codes, SARIF and JSON other tools parse | **deep** — output shape and exit codes are a promise to every caller |
| `packages/*/package.json` | what ships, and the exact `circle-ir` pin | **OWNER_DECISION** when the `circle-ir` pin, the package's own version, `files` or `bin` changes; a routine dependency bump is normal |
| `.github/workflows/`, `.github/reviewer/` | CI, release, and this reviewer | **OWNER_DECISION** — a workflow that publishes, or a weaker gate, is a maintainer's call |
| `scripts/publish-gate.mjs`, `release-check.mjs`, `verify-install.mjs`, `check-pins.mjs`, `check-release-train.mjs`, `self-scan.mjs` | the gates every release passes | **OWNER_DECISION** — loosening a gate is a decision, not a fix |
| the gate tests: `packages/mcp-server/tests/one-answer.test.ts`, `three-state.test.ts`, `modules.test.ts`, `pack-manifest.test.ts` | the promises CI checks by name | **OWNER_DECISION** if an assertion is removed or weakened; normal if only added to |
| `plugins/`, `.claude-plugin/`, `.cursor-plugin/`, `smithery.yaml`, `packages/mcp-server/server.json` | what an editor installs and runs, and the public listings | **OWNER_DECISION** — a plugin launches one exact server release; hooks run on users' machines |
| `README.md`, docs | what a user reads | normal, plus no internal names, hostnames or customer text |

## What goes wrong here, specifically

- **Something private in a public repository.** Scan output, customer findings, tokens, internal
  hostnames, internal repository names or `.env` files. The `public-content-check` workflow catches
  the obvious shapes; a name or a hostname is your job. Report it as **Must fix**.
- **A model call in the server package.** The server is deterministic (CONTRIBUTING). Anything that
  calls a model belongs in an optional module that the server loads but never bundles.
- **A consumer-visible change with no changelog entry**, or one where a consumer that does not adapt
  gets a wrong answer rather than an error and the entry has no `Consumer Impact` section.
- **An unknown turned into no findings.** A scan that could not parse or resolve a file must say so,
  not report it clean.
- **A test that would still pass with the change reverted**, and coverage thresholds lowered rather
  than met (they only ratchet upward).
- **An action pinned by tag.** Every `uses:` is a full commit SHA with its tag in a comment
  (`scripts/action-pins.test.mjs`).
