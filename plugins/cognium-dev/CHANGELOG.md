# Changelog

All notable changes to the Cognium SAST plugin (`cognium-dev`) are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.2.8] - 2026-12-30

Claude Code manifest 0.2.8, Cursor manifest 0.1.8.

### Changed

- **The MCP server pin moved from `@cognium/mcp-server@1.2.2` to `@cognium/mcp-server@1.3.0`** in both MCP configs and `smithery.yaml`. 1.3.0 is tested against `circle-ir` 4.34.0. No tool or input schema changes; the answers of `scan`, `taint_paths` and `attack_surface_summary` gain a `coverage` object that says whether every file was analysed. Scan results can change: the engine finds more JS/TS, Java, Python and Go flows and drops many false positives. Cached calls are faster than in 1.2.2, and a project scan no longer depends on how busy the machine is. A tool module built on circle-ir 4.32 (`circle-ir-ai` 4.62.0 to 4.64.0) is refused at load; use `circle-ir-ai` 4.65.0 or later.

## [0.2.7] - 2026-12-27

Claude Code manifest 0.2.7, Cursor manifest 0.1.7.

### Changed

- **The MCP server pin moved from `@cognium/mcp-server@1.2.1` to `@cognium/mcp-server@1.2.2`** in both MCP configs and `smithery.yaml`. 1.2.2 is tested against `circle-ir` 4.32.0 and changes no tool, input or output schema. Scan results can change: the engine adds rules, finds more JS/TS and Python flows and drops several false positives, and the server now forwards the tree's `*.properties` and `*.plist` files to it. A tool module built on circle-ir 4.30 (`circle-ir-ai` 4.60.x, 4.61.0) is refused at load; use `circle-ir-ai` 4.62.0 or later.

## [0.2.6] - 2026-12-24

Claude Code manifest 0.2.6, Cursor manifest 0.1.6.

### Changed

- **The MCP server pin moved from `@cognium/mcp-server@1.2.0` to `@cognium/mcp-server@1.2.1`** in both MCP configs and `smithery.yaml`. 1.2.1 is tested against `circle-ir` 4.30.2 and changes no tool, input or output schema; its analysis changes (`env_input` findings capped by sink, Java proximity-only pairings dropped, JS/TS and C# fixes) can change scan results. A tool module built on circle-ir 4.29 (`circle-ir-ai` 4.59.x) is refused at load; use `circle-ir-ai` 4.60.0 or later.

## [0.2.5] - 2026-12-23

Claude Code manifest 0.2.5, Cursor manifest 0.1.5.

### Changed

- **The MCP server pin moved from `@cognium/mcp-server@1.1.3` to `@cognium/mcp-server@1.2.0`** in both MCP configs. 1.2.0 is tested against `circle-ir` 4.29.0, whose analysis changes (fewer SSRF and C# false positives, `path_kind` on findings, real per-method cyclomatic complexity) can change scan results. It adds one tool, `diff_stable_ids`, so the pinned server now serves the eighteen tools the README lists, and `list_entry_points` gains optional output fields (the entry-point index); no existing input or output field changes. It also refuses `COGNIUM_MCP_MODULES` entries that are not bare npm package specifiers (#96).
- **The README catches up with 0.2.4.** It gives both manifest versions, lists all eighteen tools the pinned server serves (it listed eleven), points to [RELEASING.md](../../RELEASING.md#anthropics-plugin-directory) for Anthropic's plugin directory instead of the old community-directory forms, and validates with `--profile directory --strict`.
- **What a local stdio server limits.** It limits where the plugin can be listed, not which clients can use it: a directory that only accepts a hosted HTTPS endpoint (OpenAI's) can take the skills but not the tools, while Anthropic's directory and every local client start the same `npx` command.

## [0.2.4] - 2026-12-22

Claude Code manifest 0.2.4. The Cursor manifest stays at 0.1.4.

### Changed

- **Ready for Anthropic's plugin directory.** The Claude Code manifest declares the one host the plugin reaches, `registry.npmjs.org`, from which `npx` fetches the pinned `@cognium/mcp-server`. The server itself makes no network calls. Keywords follow the listing set (`static-analysis`, `code-review`, `coding-agent`, `claude-code`, `sarif` added). `claude plugin validate ./plugins/cognium-dev --profile directory --strict` passes. The MCP server pin (`@cognium/mcp-server@1.1.3`), tools and behaviour are unchanged.

## [0.2.3] - 2026-12-22

Claude Code manifest 0.2.3, Cursor manifest 0.1.4.

### Changed

- **Display name and descriptions.** The plugin is listed as "Cognium" (was "Cognium SAST"), and the plugin and marketplace descriptions describe cognium, the open-source checking engine behind Cognium Autonomous Loop. The MCP server pin (`@cognium/mcp-server@1.1.3`), tools and behaviour are unchanged.

## [0.2.2] - 2026-12-08

Claude Code manifest 0.2.2, Cursor manifest 0.1.3.

### Changed

- **The MCP server pin moved from `@cognium/mcp-server@1.1.1` to `@cognium/mcp-server@1.1.3`** in both MCP configs. 1.1.3 is tested against `circle-ir` 4.26.3, whose analysis fixes can change scan results. The tool list and input schemas are unchanged; scan findings now include `pass` (since 1.1.2).

  **Consumer Impact** (from server 1.1.2): a `scan` `disabledPasses` entry that is a finding `rule_id`, or any other value the engine does not disable, now returns an error instead of a scan that still contains the finding. Pass the finding's `pass` instead. See `packages/mcp-server/CHANGELOG.md`.

## [0.2.1] - 2026-12-06

Claude Code manifest 0.2.1, Cursor manifest 0.1.2.

### Changed

- **The MCP server is pinned.** Both MCP configs start `@cognium/mcp-server@1.1.1` instead of `npx -y @cognium/mcp-server`, which ran whatever `latest` was at every editor start. A new server release now reaches plugin users only through a plugin update that moves the pin.

### Fixed

- The MCP file section states that Cursor and Claude Code supply MCP roots, and shows `COGNIUM_MCP_ALLOWED_ROOTS` for a host that sends none. The shipped `mcp.json` and `.mcp.json` still name no directory.

## [0.2.0] - 2026-10-03

Claude Code manifest 0.2.0. The Cursor manifest stays at 0.1.1.

### Added

- **The `find_callers` suggestion** (Claude Code only). After a `Read` or `Grep` whose output names a Java method declaration, a `PostToolUse` hook adds one line of context suggesting `find_callers` for that method, once per method per session. It only suggests: it calls no tool and changes nothing. Turn it off with the **Suggest find_callers after reading Java** option in `/config`, or `COGNIUM_SUGGEST_FIND_CALLERS=off` outside the plugin.

## [0.1.1] - 2026-10-02

### Changed

- **The plugin moved to [cogniumhq/cognium-mcp](https://github.com/cogniumhq/cognium-mcp)**, next to the MCP server it drives. Its files, its name (`cognium-dev`) and the marketplace name (`cognium`) are unchanged.
- A marketplace added from the old repository has to be added again from the new one: in Claude Code, `/plugin marketplace add cogniumhq/cognium-mcp`; in Cursor, import `https://github.com/cogniumhq/cognium-mcp`.
- The MCP configuration is unchanged: it still starts `@cognium/mcp-server` through `npx`.

## [0.1.0] - 2026-08-31

### Added

- Cursor plugin bundle: MCP (`@cognium/mcp-server` via `npx`), skills, rules, commands, and a SAST reviewer agent.
- Repo-root `.cursor-plugin/marketplace.json` so this GitHub repository can be imported as a Cursor team marketplace.
- Claude Code manifests: `.claude-plugin/plugin.json`, `.mcp.json`, and repo-root `.claude-plugin/marketplace.json` (`name`: `cognium`).
- OpenAI skills-only packaging notes in `openai/README.md` (no hosted MCP URL).
