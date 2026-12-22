# @cognium/mcp-server

MCP server for [cognium](https://www.npmjs.com/package/cognium), the open-source checking engine: deterministic static-analysis (SAST) tools and reference resources for coding agents (Claude Code, Cursor, Claude Desktop, VS Code, Codex CLI, Gemini CLI, Zed, Cline). The engine is the open-source checking engine behind [Cognium Autonomous Loop](https://cognium.net); its core library is [circle-ir](https://www.npmjs.com/package/circle-ir).

Ships every deterministic capability of circle-ir — polyglot taint analysis, cross-file taint paths, entry-point enumeration, CWE metadata, sanitizer lookups — as MCP tool calls that an LLM can chain without ever guessing at the SAST engine's internal state.

- **Zero LLM in the analysis path.** Every finding this server returns comes from the deterministic circle-ir pipeline. LLM-side reasoning is fed by these tools; it does not decide them.
- **Cache-first.** The server holds up to 3 recent project analyses in memory, keyed by option-set and invalidated by file `mtime`. Repeated tool calls on the same project reuse the cached analysis.
- **Size-bounded output.** Findings, taint paths, and snippets are truncated at safe defaults so a single tool call cannot blow past a client context window.

## Install

```bash
npm install -g @cognium/mcp-server
```

The command is `cognium-mcp-server` (`mcp-server-cognium-dev` still works, so existing setups keep running). If you have the `cognium` CLI, `cognium mcp` starts the same server.

Or run in place from a clone of this repository:

```bash
npm install
npm run build
node packages/mcp-server/dist/bin.js
```

## Client configuration

A tool reads a path only when it lies inside an allowed root. On stdio that root is the client's MCP roots when the client sends them, and `COGNIUM_MCP_ALLOWED_ROOTS` when it does not. When both are present, the client's roots only narrow the variable. With neither, the server still connects and the first `scan` fails with `path is not allowed: no allowed roots`. That refusal is the secure default. The directory the process was started in is never a root. Where a snippet below shows an example directory, replace it with your project directory.

The examples start the latest release each time the client launches the
server. To choose when you upgrade, pin a version:
`@cognium/mcp-server@<version>`.

### Claude Desktop

Claude Desktop does not send MCP roots, so `COGNIUM_MCP_ALLOWED_ROOTS` is required. The server it starts has no allowed root until this entry names one.

Add to `~/Library/Application Support/Claude/claude_desktop_config.json` (macOS) or `%APPDATA%\Claude\claude_desktop_config.json` (Windows):

```json
{
  "mcpServers": {
    "cognium": {
      "command": "npx",
      "args": ["-y", "@cognium/mcp-server"],
      "env": {
        "COGNIUM_MCP_ALLOWED_ROOTS": "/absolute/path/to/your/project"
      }
    }
  }
}
```

Replace `/absolute/path/to/your/project` with your project directory. On Windows, write a Windows path and escape each backslash (`C:\\absolute\\path\\to\\your\\project`). Several directories are separated by `:` on macOS and Linux and by `;` on Windows.

### Claude Code

Claude Code supplies MCP roots in a local session. It answers `roots/list` with the session's launch directory and every directory added with `--add-dir`, `/add-dir`, or `additionalDirectories`. A path inside those roots scans with no `env` entry:

```bash
claude mcp add cognium -- npx -y @cognium/mcp-server
```

When that session sends no MCP roots, or declares the capability and does not answer `roots/list`, the scan fails with no allowed roots until the variable names the project directory. Replace the example directory with yours:

```bash
claude mcp add cognium --env COGNIUM_MCP_ALLOWED_ROOTS=/absolute/path/to/your/project -- npx -y @cognium/mcp-server
```

Roots the client does send only narrow `COGNIUM_MCP_ALLOWED_ROOTS`. The directory you scan has to lie inside the variable.

### Cursor

Cursor supplies MCP roots: the workspace folders it returns from `roots/list`. A path inside the open workspace scans with no `env` entry.

Add to `~/.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "cognium": {
      "command": "npx",
      "args": ["-y", "@cognium/mcp-server"]
    }
  }
}
```

When Cursor sends no MCP roots, or declares them and does not answer `roots/list`, add the `env` entry from the Claude Desktop example and replace the example directory with your project directory. Roots the client does send only narrow that directory.

The [cognium-dev plugin](../../plugins/cognium-dev) starts this same command for Cursor (`mcp.json`) and Claude Code (`.mcp.json`) and relies on the MCP roots those hosts supply, so those files set no `COGNIUM_MCP_ALLOWED_ROOTS`. When a host supplies none, add the `env` entry there and replace the example directory with your project directory. The plugin also ships skills, rules, commands, and a SAST reviewer agent.

### Other clients

Each client below starts the server over stdio. None of their MCP docs says the
set-up shown sends MCP roots, so every example sets
`COGNIUM_MCP_ALLOWED_ROOTS`. If a client does send roots, they only narrow the
variable, so the directory you scan has to lie inside it. Replace
`/absolute/path/to/your/project` with your project directory. On Windows, write
a Windows path and escape each backslash (`C:\\absolute\\path\\to\\your\\project`);
several directories are separated by `:` on macOS and Linux and by `;` on
Windows.

#### VS Code (GitHub Copilot)

Add to `.mcp.json` at the workspace root, or to `~/.copilot/mcp-config.json`
(`$COPILOT_HOME/mcp-config.json` when `COPILOT_HOME` is set) for every
workspace:

```json
{
  "mcpServers": {
    "cognium": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "@cognium/mcp-server"],
      "env": {
        "COGNIUM_MCP_ALLOWED_ROOTS": "/absolute/path/to/your/project"
      }
    }
  }
}
```

VS Code's docs do not say which MCP roots a Copilot connection receives, so
keep the variable. An existing editor-managed `.vscode/mcp.json` (top-level key
`servers`, same `type`, `command`, `args` and `env` fields) still works until
VS Code removes that format; that client sends the workspace folders as MCP
roots.

#### Codex CLI

```bash
codex mcp add cognium --env COGNIUM_MCP_ALLOWED_ROOTS=/absolute/path/to/your/project -- npx -y @cognium/mcp-server
```

That writes the entry to `~/.codex/config.toml`. To write it by hand, there or
in a trusted project's `.codex/config.toml`:

```toml
[mcp_servers.cognium]
command = "npx"
args = ["-y", "@cognium/mcp-server"]

[mcp_servers.cognium.env]
COGNIUM_MCP_ALLOWED_ROOTS = "/absolute/path/to/your/project"
```

#### Gemini CLI

Add to the project's `.gemini/settings.json`, or to `~/.gemini/settings.json`
for every project:

```json
{
  "mcpServers": {
    "cognium": {
      "command": "npx",
      "args": ["-y", "@cognium/mcp-server"],
      "env": {
        "COGNIUM_MCP_ALLOWED_ROOTS": "/absolute/path/to/your/project"
      }
    }
  }
}
```

#### Zed

Add under `context_servers` in Zed's settings file (the
`zed: open settings file` action opens it):

```json
"context_servers": {
  "cognium": {
    "command": "npx",
    "args": ["-y", "@cognium/mcp-server"],
    "env": {
      "COGNIUM_MCP_ALLOWED_ROOTS": "/absolute/path/to/your/project"
    }
  }
}
```

#### Cline

In the Cline panel, open **MCP Servers**, then **Configure** and
**Configure MCP Servers**, which opens `cline_mcp_settings.json`. The Cline
CLI reads `~/.cline/data/settings/cline_mcp_settings.json`. Add:

```json
{
  "mcpServers": {
    "cognium": {
      "command": "npx",
      "args": ["-y", "@cognium/mcp-server"],
      "env": {
        "COGNIUM_MCP_ALLOWED_ROOTS": "/absolute/path/to/your/project"
      }
    }
  }
}
```

## Tools

| Tool | Purpose |
| ---- | ------- |
| `scan` | Run the full polyglot SAST pipeline on a file or directory. Returns SastFindings + per-file taint flows + cross-file taint paths. |
| `explain_finding` | Enrich a single finding id with CWE metadata, remediation, CVSS-like score, and sanitizer suggestions. |
| `taint_paths` | List cross-file taint flows filtered by source file, sink file, or sink type. |
| `list_entry_points` | Enumerate every attacker-reachable handler (HTTP routes, middlewares, event listeners) grouped by framework, and the engine's entry-point index (`entry-index@0.1`, by stable declaration id) beside them. |
| `list_reachable_sinks` | List every sink of a given category that has a real taint flow reaching it (excludes lexical-only matches). |
| `attack_surface_summary` | Roll-up: entry points × sinks × cross-file taint paths + top files by finding count. |
| `check_sanitizer` | Deterministic yes/no on whether a function is a recognized sanitizer for a sink category. |
| `describe_sink` | CWE, remediation, CVSS-like severity, and sanitizer list for a sink category. |
| `describe_source` | Every framework API pattern circle-ir treats as a source of a given category. |
| `find_similar` | Given a finding id, return other findings sharing the same `rule_id` and/or `sink_type`. |
| `find_callers` | Who calls a method, with a resolution tier on every answer and a reason on every site it could not resolve. Java. |
| `find_callees` | What a method calls, with the same tiers and reasons. Java. |
| `dependency_calls` | For a Maven dependency bump: every call into the artifact, the tests that reach each one, and the sites that cannot be ruled in or out. Java. Computed by `@cognium/code-facts` 0.1.0, installed with the server. |
| `find_dead_code` | Per declaration, the engine's `dead-code@0.1` fact (`live`, `may-be-live` with reasons, or `dead`, with the paths from an entry and the first test that reaches it), and a `decision` under the rule "no inferred edge decides", against the roots listed in `entrySet`. TypeScript, JavaScript, Java, Python, Go. |
| `removal_reach` | For two checked-out trees, every removed declaration with what reached it at the base (`removal-reach@0.1`; moves and renames listed apart), each with the same `decision`, and `allUnreachable` over the change. TypeScript, JavaScript, Java, Python, Go. |
| `diff_stable_ids` | For two checked-out trees, every declaration by stable id (`ids@0.1`) whose body changed, that was added or removed, or that moved or was renamed (with the evidence that paired it). TypeScript, JavaScript, Java, Python, Go. |
| `analyze_dependencies` | Known advisories in a project's resolved dependencies (Maven, Gradle; npm, pnpm, Yarn), matched against the OSV advisory snapshot you supply per ecosystem; with `baseline_root`, what a change removed and added. See below. |
| `refresh` | Manually invalidate the cache for one project or every project. |

### `analyze_dependencies`

Resolves each manifest directory to its dependency set from the best input
present, and says which: a caller-named file (`resolved`), `gradle.lockfile`,
the `dependency-tree.txt` / `dependency-list.txt` a build writes
(`mvn dependency:tree -DoutputFile=dependency-tree.txt`), or else the build
file itself (`kind: "declared"`, direct dependencies only). It then matches
every coordinate against the advisory snapshot at `advisory_db` — a directory
of OSV records, as `unzip Maven/all.zip` from OSV.dev leaves it; default
`<project_root>/.cognium/advisory/osv-maven`.

npm projects (`ecosystems: ["npm"]`, or by default when the tree has npm
manifests and an npm snapshot is present) resolve per directory holding a
`package.json`, best input first: a caller-named file (`resolved` with kind
`npm-package-lock`, `pnpm-lock` or `yarn-lock`); a `pnpm-lock.yaml`, read as
one manifest per workspace importer, each with only the packages that importer
reaches; `package-lock.json`; `yarn.lock`; else `package.json` itself (direct,
declared). A range, dist-tag or `unknown` version is counted as unresolved and
never matched, and `node_modules/` is never read. The npm snapshot is
`advisory_dbs.npm` (`unzip npm/all.zip`; default
`<project_root>/.cognium/advisory/osv-npm`), and npm versions compare by
SemVer. With npm in the answer, `advisoryDb` lists one entry per ecosystem; a
Maven-only answer is unchanged.

It never downloads a snapshot and never runs a build: the answer depends only
on the tree, the snapshot and this version, and carries the snapshot's
`digest` and `snapshotDate` (the newest record in it) so the caller can pin
both. Each match gives the advisory id and aliases (CVE), the affected ranges,
the later fixed versions, the record's own severity fields (copied, never
ranked), the dependency's path from a direct dependency, and the version the
POMs declare for it with where that comes from (`direct`, `property`,
`dependencyManagement`, a parent's, a BOM, an external parent). Withdrawn
records are listed by id and never matched. Test-only dependencies are left
out unless `include_dev` is true.

With `baseline_root` (the same project at an earlier commit), the answer adds
`delta` — advisories `removed`, `added` and `persisting`, each with the
versions seen on both sides, and the dependency drift — and the baseline's
`resolution`, both under the one snapshot.

## Resources

| URI | Content |
| --- | ------- |
| `cognium://sast-finding-schema` | JSON Schema for `SastFinding` |
| `cognium://sink-catalog` | Every taint sink pattern known to circle-ir |
| `cognium://source-catalog` | Every taint source pattern |
| `cognium://sanitizer-catalog` | Every sanitizer entry, indexed by sink type |
| `cognium://passes` | Contents of circle-ir `docs/PASSES.md` — canonical pass registry |

## Suggested tool-call flow

1. `scan` on the project root to prime the cache and get a summary.
2. `attack_surface_summary` for a security-posture overview.
3. Iterate over the highest-severity findings with `explain_finding` for CWE context.
4. `find_similar` to catch the same pattern elsewhere.
5. Before proposing a fix, `check_sanitizer` any proposed wrapper against the target sink type.
6. Before changing a method, `find_callers` on it to see what depends on it.

## The Claude Code plugin's `find_callers` suggestion

This repository also ships a Claude Code plugin (`plugins/cognium-dev`). With it
enabled, a `Read` or `Grep` whose output names a Java **method** declaration adds
one line of context **suggesting** `find_callers` for that method, with the
symbol filled in — once per method per session.

**It only suggests.** It calls no tool, runs no analysis, reads no file and
changes nothing; calling the tool stays the agent's decision. Turn it off with
the plugin's **Suggest find_callers after reading Java** option in `/config`, or
`COGNIUM_SUGGEST_FIND_CALLERS=off` outside the plugin. It is a plugin feature and
changes nothing about the server: the tools, their schemas and their answers are
the same with it and without it.

## Calls into a dependency

`dependency_calls` takes `project_root` (the tree after the bump) and
`artifact` (`groupId:artifactId[:version]`). The artifact's packages come from
`jar_path`, else the jar in the local Maven repository (`maven_repo_dir`,
`$MAVEN_REPO_LOCAL` or `~/.m2/repository`) for a versioned coordinate, else a
built-in table of common artifacts; `packageSource` says which, and an
artifact none resolves is refused rather than answered as "0 calls". The
answer is the object `cognium depcalls -f json` (formerly `cognium-dev depcalls`) prints: `calls[]` with the
tests reaching each (covered when `tests[0].class` is `strong`), `covered`,
`uncovered`, `unattributedSites[]` and `partial[]`, plus `engine`, `facts`,
`counts` and truncation.

It is computed by `@cognium/code-facts` 0.1.0, an exact dependency of the
server since 0.8.1, on the same `circle-ir` (4.23.0) the server pins, so one
`circle-ir` is installed. If the package cannot be loaded, the tool answers
with one line saying so, and every other tool keeps serving.

## Dead code and removals

`find_dead_code` takes `project_root`; `removal_reach` takes `project_root`
(the head) and `baseline_root` (the base), two separate checkouts. Both take
`language` (`typescript` · `javascript` · `java` · `python` · `go`; by default
the one family present), `root_kinds` (default every entry kind except `test`)
and `limit`. The engine's answer is passed through unchanged.

Each declaration also carries a `decision` under one rule,
`no-inferred-edge-decides@0.1`. An inferred edge neither proves code live nor
proves it dead:

| `decision.outcome` | When | `because` |
| ---- | ---- | ---- |
| `reachable` | a strong path: from a `declared` or `conventional` entry over `exact` or `polymorphic` calls | `strong-path` |
| `unreachable` | no path of any kind from any root, no unresolved site that could bind to it, no unparsed file that could reach it | all four of `no-strong-path`, `no-weak-path`, `no-unresolved-site`, `no-partial-file` |
| `undecided` | anything else: a person decides | any of `inferred-entry`, `inferred-call`, `reference`, `unresolved-site`, `partial-file`, `partial-at-head` (its file did not parse at the head, so it may not be removed at all), `no-entries` |

Read a decision against the evidence next to it:

- `entrySet` lists the roots the walk started from: their kinds, their
  certainty, where they are, and a digest.
- `scope` gives how many files were read, and which directories were skipped.

With no roots, nothing is `unreachable`. `removal_reach` sums the change up in
`decisions.allUnreachable`:

- `true` when something was removed and every removal is `unreachable`;
- `false` when any removal is `reachable`;
- `null` otherwise.

The tools refuse these with one line:

- an empty `root_kinds`;
- a language with no files under a root;
- two roots that are the same directory or overlap;
- a tree of 50,000 files or more, since an answer over part of a tree could
  call live code dead.

## Stable-id diff and the entry-point index

`diff_stable_ids` takes `project_root` (the head) and `baseline_root` (the
base), `language` and `limit`, as `removal_reach` does. It compares the two
trees' declarations by stable id (`ids@0.1`, the engine's `diffStableIds`) and
pairs moves and renames (`detectMoves`):

- `changed[]`: the same declaration id with a new body hash, `before` and
  `after`;
- `added[]` and `removed[]`: what is left once moves are paired;
- `moved[]`: settled pairs, `relation` one of `moved`, `renamed`,
  `moved-renamed`, `signature-changed`, with the `evidence` that settled it;
- `renamed[]`: the pairs of `moved[]` whose relation is `renamed` or
  `moved-renamed`, listed again on their own;
- `moveCandidates[]`: pairs the engine would not settle, a hint only (both
  sides stay in `added[]` and `removed[]`);
- `summary`: every count, unchanged declarations included;
- `partialFiles`: files that did not parse, per side. A declaration under a
  parse error can be missing from that side.

`list_entry_points` keeps every field it had: `entryPoints[]` lists the
handlers the taint scan registers, grouped by framework. Next to them it now
returns the engine's entry-point index, the one `find_dead_code` and
`removal_reach` start from and `cognium entries -f json` prints:

- `scheme` (`entry-index@0.1`) and `entryIndexDigest` at the top level. The
  digest covers the whole index, so it is the one `find_dead_code` reports.
- `index`: `language`, `engine`, `summary` (by kind), `byCertainty`,
  `totalEntries`, `truncated`, `entries[]`, `unresolvedRegistrations[]`,
  `partial[]`, `partialFiles[]`, `scope`. Each entry is the engine's,
  unchanged (`id`, `kind`, `certainty`, `file`, `line`, `evidence`, …), plus
  `decl` (its `ids@0.1` id), `route { method, path }` and `mounts` on a route,
  and `guards` (empty: the engine records none yet).
- The inputs are unchanged. `index.entries` holds the first 500 entries, and
  `index.truncated` says when there are more. The counts and the digest
  always cover every entry.
- A scan route that is the same registration as an index route (same file,
  same registration line, same HTTP method) also carries the index's `decl`
  and `certainty`.
- The index is built for Java, TypeScript / JavaScript, Python and Go. When
  it cannot be (another `language`, a tree with several of those families
  and no `language`, a tree too large), `indexUnavailable` says why, and the
  rest of the answer is as before.

The index is a separate object because the two lists differ. The index has
exports, mains and tests, and one entry per mount chain. The scan has
middleware and Rust, Bash and HTML. `entryPoints[].route` is already a
string.

## Reading a navigation answer

`find_callers` and `find_callees` report a **tier** on every answer and a
**reason** on every call site they could not resolve, because a caller list is
only useful if you know whether it is complete.

| Tier | What it means |
| ---- | ------------- |
| `exact` | The receiver's static type was known and the target was unique in it. Act on these. |
| `polymorphic` | Dispatch is open. `candidates` lists every implementation that could run, and `target` is the declaring member. |
| `inferred` | Bound by the method name alone, with no receiver type to confirm it. **A lead to check, never a caller.** |

`inferred` is a floor and is never promoted. It is also never produced when a
receiver's type *is* known and lacks the method: on a 405-file Java
repository, 78 of 147 name-only "callers" of one method had a receiver whose
own declared type could not have had it, so that case is now no answer plus a
reason rather than a weak answer.

Every non-answer carries one of `external` (the target is outside the searched
tree — the JDK, a framework), `dynamic` (reflection), `generated` (the member
only exists after annotation processing, such as a Lombok accessor),
`parse-error`, `unsupported-language`, or `unknown` (in the tree, and the call
graph could not bind it). A large `external` count usually means the name is a
common one, not that the answer is poor.

`scope` states what was searched and what was skipped, so a count can be read
against its denominator, and `truncated` appears whenever a list was cut.

### What the tiers measure

The navigation tools resolve **Java**. A file in another language is reported
as `unsupported-language` and is not counted in `scope.searched`, so an answer
never implies a language was searched when it was not.

These numbers come from an independent evaluation against compiler-backed
ground truth — a sample of call sites in [WebGoat](https://github.com/WebGoat/WebGoat),
each site's callee resolved by the Eclipse JDT compiler, with a pinned
[ripgrep](https://github.com/BurntSushi/ripgrep) answering the same queries as
a baseline. Every figure carries its denominator, and the baseline is on the
same line so the comparison is visible rather than asserted.

**Measured on `@cognium/mcp-server` 0.5.0 with `circle-ir` 4.10.0** (see the
[0.5.0 changelog entry](./CHANGELOG.md#050---2026-10-02)). Navigation answers
have changed since: from 0.7.0 (`circle-ir` 4.16.1) they are given per overload
and through dispatch. The figures below are the 0.5.0 measurement.

| | this server | ripgrep baseline |
| --- | --- | --- |
| `exact` precision | **100 %** — 142 of 142 answers that landed on a resolved site (0.5.0) | — (it claims no `exact`) |
| recall, all sampled sites | 34.1 % | 92.3 % |
| recall, targets declared in the repository | 79.6 % | — |
| precision of a plain name match | — | 60.6 % |

Two of those rows need reading together rather than separately. **Recall over
all sampled sites is capped at 39.8 % for any tool that answers from an
index**, because only 186 of the 467 sampled sites have a target declared
inside the repository at all; the rest are in the JDK or a library. A text
search answers about a name wherever it is declared, so the two columns of
that row are answering different questions. The row below it — targets
declared in the repository — is the one where both columns answer the same
question.

**An `inferred` hit is not evidence of a call.** It is a method name that
matched, with no receiver type to confirm it — and the baseline row above is
the measure of what a bare name match is worth: right 60.6 % of the time on
this sample. Treat an `inferred` hit as a lead to check by opening the site,
never as a caller. That is why it is a separate tier rather than a weaker
`exact`: the label is the warning, and the tool will not promote it.

What `exact` is worth is the other half of the same point: on 0.5.0, of the
142 `exact` answers that landed on a site the compiler had resolved, **142
named the compiler's callee and none contradicted it.**

## Using it as a library

The package is side-effect free to import: nothing is built, read or connected
until you ask for it. The stdio binary is a separate file, so mounting the
server over your own transport does not spawn a subprocess.

Over HTTP, mount the handler. It is web-standard — a `Request` in, a `Response`
out — builds a fresh server per request, and serves both protocol eras:

```ts
import { createHandler } from '@cognium/mcp-server';

const handler = createHandler();
// Hono, Workers, Deno, Bun: hand it the request.
app.all('/mcp', (c) => handler.fetch(c.req.raw));
```

To inspect what the install loaded, or to connect a transport of your own:

```ts
import { createServer } from '@cognium/mcp-server';

// Floor plus whatever optional modules this install has.
const { server, discovery } = await createServer();
console.error(discovery.enablement.state); // 'floor' | 'extended' | 'commercial'
await server.connect(myTransport); // serves the 2025-era protocol only
```

`buildServer(options)` is the synchronous form: it registers exactly what you
pass and resolves nothing.

## Which directories a tool may read

Every path argument of every tool — `scan.path`, every `project_root`,
`dependency_calls`' `jar_path` and `maven_repo_dir`, nested paths such as
`site.file` and `analyze_dependencies`' `resolved[].path` and
`resolved[].applies_to`, and the path arguments of an optional module's tools
— is **confined to the allowed roots** before the tool runs (0.9.0, #37, S5):

- a path with a `..` segment is refused, wherever it would land;
- on a POSIX host a Windows-style path (backslashes, `C:`) is refused; on
  Windows a UNC path (`\\server\share`) is;
- everything else is resolved with `realpath`, so a symlink is judged by where
  it points, and refused unless that lies inside a root. A tree argument inside
  a root reaches the tool as its real path; a nested relative path is checked
  against every tree of the call.

The files a tool then finds on its own inside a tree — a build file, a
lockfile, `dependency-tree.txt`, `effective-pom.xml`, an advisory record — are
read only when their real path is still inside that tree, so a symlink planted
in a project cannot lead a read out of it either.

**The allowed roots** are:

- **the client's MCP roots**, when the client declares the `roots` capability
  (asked for on every call, so a folder the user opens counts from the next
  call). On the stdio binary they are the roots by themselves; wherever roots
  are also configured, they only narrow them — a tool may read the part of the
  client's roots that lies inside a configured root;
- **the configured roots**: `allowedRoots` passed to `buildServer()`,
  `createServer()` or `createHandler()`, else `COGNIUM_MCP_ALLOWED_ROOTS`
  (directories separated by `:`, or `;` on Windows);
- **nothing else.** With no configured root and no client roots, every path is
  refused, with one line naming `COGNIUM_MCP_ALLOWED_ROOTS`. The working
  directory is never a root: clients start servers in `/` (Claude Desktop on
  macOS) or in `$HOME`.

The opt-out is explicit: `allowedRoots: '*'` or `COGNIUM_MCP_ALLOWED_ROOTS=*`
(the client's roots, if it sends any, still narrow it). The stdio binary says
on stderr which applies.

A client that sends no MCP roots — or declares the capability and does not
answer `roots/list` — needs `COGNIUM_MCP_ALLOWED_ROOTS` in its `env`. The
[Claude Desktop](#claude-desktop) quick-start is that configuration. Replace
the example directory with your project directory:

```json
"cognium": {
  "command": "npx",
  "args": ["-y", "@cognium/mcp-server"],
  "env": { "COGNIUM_MCP_ALLOWED_ROOTS": "/absolute/path/to/your/project" }
}
```

Over HTTP, a client's MCP roots name directories on the client's machine, so
on `createHandler()` they can only narrow the roots the host configures, never
stand in for them: a host that names no roots serves no path. A host that
connects `buildServer()` to a transport of its own gets the same rule unless it
passes `clientRoots: 'establish'`. On the 2026-07-28 revision, where a server
cannot send a request to the client, a client that declares `roots` is asked
for them with an `input_required` result (`inputRequests["cognium/roots"]`, a
`roots/list` request) and the call goes on when it retries with the answer.

`dependency_calls` reads the local Maven repository (`~/.m2/repository`) only
when it lies inside a root; otherwise the artifact's packages come from the
built-in table and the answer's `note` says so. Add the repository to
`COGNIUM_MCP_ALLOWED_ROOTS`, or pass `jar_path`, to have the jar read.

## Optional tool modules

The eighteen tools above are always present. A separate package may add more by
exporting a `ToolModule`:

```ts
export default {
  id: 'example/mcp',
  version: '1.0.0',
  licence: 'MIT',
  circleIrRange: '4.9',           // the circle-ir major.minor it was built against
  register(server, ctx) {
    // ctx.cache      — the server's analysis cache, shared with every tool
    // ctx.enablement — what this install may offer; the module decides what
    //                  to register, and checks again at call time
    // ctx.allowedRoots — the real paths tools may read in the call in
    //                  progress (read it at call time: it follows the
    //                  client's MCP roots). The server has already checked
    //                  the tool's path arguments; hold any further path the
    //                  module reads to the same roots
  },
};
```

Set `COGNIUM_MCP_MODULES` to a comma-separated list of specifiers to control
what is looked for, or to `none` to look for nothing. Each specifier must be a
bare npm package specifier, resolved from `node_modules` next to the server:
`pkg`, `@scope/pkg`, or either with a subpath such as `pkg/mcp`. A URL
(`file:`, `data:`, `http:`, `https:`, `node:`…), an absolute or relative path,
a `.` or `..` segment, whitespace, or a Node built-in name is refused without
being imported, and reported like any other refused module.

**The server comes up either way.** A module that is absent, broken, wrongly
shaped or built against a different `circle-ir` minor is refused on one line of
stderr, and the eighteen built-in tools serve as normal.

A refusal is also visible to the MCP client, on both protocol eras (the
`initialize` result and `server/discover`):

- `capabilities.experimental["cognium/modules"]` is always present:
  `{ circleIr, loaded: [{ id, version, licence, circleIrRange }], refused:
  [{ specifier, reason, id?, version?, builtAgainst?, installed? }] }`. On a
  version-skew refusal, `builtAgainst` is the `circle-ir` the module declares
  and `installed` the one this server pins.
- `instructions` carries the same facts as one paragraph when, and only when,
  something was refused.

A module that throws while registering is reported the same way.

| Variable | Effect |
|---|---|
| `COGNIUM_MCP_MODULES` | Which module specifiers to look for: bare npm package names, comma-separated. Paths and URLs are refused. `none` disables. |
| `COGNIUM_MCP_ALLOWED_ROOTS` | The directories tools may read, `:`-separated (`;` on Windows), narrowed to the client's MCP roots when it sends them. Unset: only the client's MCP roots, and with none every path is refused (never the working directory). `*` turns confinement off. |
| `COGNIUM_ENDPOINT` | An opaque endpoint passed through to modules. The server never parses or connects to it. |
| `COGNIUM_LICENSE` | A licence token, verified offline. Also read from `$COGNIUM_CONFIG_DIR/license`, default `~/.cognium/license`. |
| `COGNIUM_LICENSE_PUBKEY` | Extra verification keys as `kid=key[,kid=key]`, base64url raw Ed25519, merged over the published ones. A bare key with no `kid=` matches any token, which is a development convenience and not for production. |

A token is `cognium-lic-v1.<base64url payload>.<base64url Ed25519 signature>`.
The payload is `{ kid, org, tier, iat, expiry, entitlements? }` and the
signature covers its **canonical** form (RFC 8785), so a token survives being
re-encoded in transit. `kid` names the signing key, so keys rotate without
invalidating tokens already issued: a verifier holds the old key as long as
tokens signed by it are still in date. An `expiry` given as a bare date is good
through the whole of that UTC day. A field the verifier does not know is still
covered by the signature; a known field of the wrong shape is `malformed`.

Verification is offline — a published key, no network, nothing cached or
written. No key is baked in yet, so tokens currently report `no-key`.

No telemetry, no phone-home, and no feature is locked behind a token: the state
decides what is *listed*, and the terms carry the grant.

## What a response and a tool tell you

- **`provenance`** is the last field of every successful response:
  `"deterministic"` for all eighteen built-in tools. A tool from an optional module
  that used a model says `llm: <model>`.
- **`outputSchema` and `structuredContent`.** Every built-in tool declares an
  `outputSchema` in `tools/list`, and every successful response carries
  `structuredContent`: the same object as the JSON in `content[0].text`. The
  schema pins the top-level envelope; nested engine objects are open, so the
  engine may add a field inside them in a minor. An `isError` result carries
  text only.
- **Annotations** are declared on every tool in `tools/list`. Seventeen of the
  eighteen are `readOnlyHint: true`; none reaches the network
  (`openWorldHint: false`) or deletes anything (`destructiveHint: false`).
  `refresh` is not read-only: it writes no file, but it clears the server's
  in-memory cache.
- **Errors.** A malformed request gets a JSON-RPC error: `-32602` for bad
  parameters or a tool that does not exist, `-32601` for an unknown method. A
  well-formed call a tool cannot serve — an unknown sink type, a missing path —
  is a normal result with `isError: true` and a message that says what to do.
- **Protocol revisions.** The server speaks MCP 2026-07-28 and the 2025-era
  revisions before it, from the same binary and the same HTTP handler. A client
  that opens with `initialize` and one that opens with `server/discover` are
  both served; nothing has to be configured.

## Development

```bash
npm run build       # tsc + chmod +x dist/bin.js
npm run typecheck   # tsc --noEmit
npm test            # vitest run (unit, three-state matrix, one answer, stdio smoke, client e2e)
```

Several suites drive the built binary, so build before testing. The client
end-to-end suite (`tests/e2e/`) connects `@modelcontextprotocol/client` to it
over stdio and calls every tool on the projects in `tests/fixtures/e2e/`. From the repository
root, `npm run check:pins` checks the `circle-ir` pin and
`node scripts/verify-install.mjs <tarball>` installs a packed build into an
empty directory and checks what it serves.

## License

MIT, for this package. The optional peer `circle-ir-ai` is outside the
open-source part: it is a separate package with its own licence, which is not
MIT (PolyForm Noncommercial 1.0.0 as of `circle-ir-ai` 4.32.0; check its npm
page). npm never installs it with this package. When it is installed next to
the server, the server loads its tools from `circle-ir-ai/mcp` by default and
lists the module under `capabilities.experimental["cognium/modules"]`. Set
`COGNIUM_MCP_MODULES=none` to run only this package's MIT tools.
