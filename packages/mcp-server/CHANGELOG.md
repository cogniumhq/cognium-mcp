# Changelog

All notable changes to `@cognium/mcp-server` are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/)
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- **`scan` reports a per-file taint flow at the severity the `cognium` CLI gives
  it** (cognium-mcp#162). The flow's `severity`, and the `severity` filter on
  flows, used the sink type's severity alone and ignored the flow's `tags`. Now
  they apply the CLI's policy (`applyTagSeverityDowngrade`):
  - a JSX `href` in a project on React 19 or later
    (`react-19:javascript-url-blocked`) is `low`;
  - a sink at a library API surface (`library-api-surface:caller-responsibility`)
    and a spawn-family call with an argument array and no shell
    (`argv-no-shell:argument-injection`) are `medium` at most.

  For callers: such flows drop from `critical` or `high` to `medium`, or to
  `low`. A `severity: ["critical"]` or `["high"]` filter no longer returns them;
  `["medium"]` or `["low"]` does. Findings, `summary.bySeverity` and flows
  without one of these tags are unchanged.
- **The analysis gets the project's npm manifest, as in the CLI.** The nearest
  `package.json` and `package-lock.json` / `npm-shrinkwrap.json` at or above the
  scanned folder (up to a `.git` folder) go to circle-ir as
  `dependencyContext.js`. Before, the React 19 tag above never appeared over MCP.
  For callers: in a project on React or React DOM 19 or later, a flow into a JSX
  `href` carries that tag, is `low` and has half its confidence; the js-yaml
  deserialization gate reads the installed js-yaml major, as it does in the CLI.
  This reaches every tool that reads the scan cache. A changed manifest refreshes
  a cached answer.

  In a confined call (allowed roots, `COGNIUM_MCP_ALLOWED_ROOTS` or the client's
  MCP roots) the walk climbs no higher than the allowed root that holds the
  scanned folder, and a manifest whose real path leads out of the roots (a
  symlink) is not read, as for every file a tool finds on its own. So a folder
  scanned at a root below its `package.json` gets no React 19 tag. Unconfined
  (`'*'`) and outside a tool call the walk is the CLI's.

## [1.3.0] - 2026-12-30

Tested against `circle-ir` **4.34.0** (pin moved from 4.32.0) and `circle-ir-ai`
**4.65.0**. No tool or input schema changes; the answers of three tools gain a
`coverage` object (below). This is a new circle-ir **minor**: an optional tool module built against circle-ir 4.32 (`circle-ir-ai`
4.62.0 to 4.64.0) is refused at load by this release; use `circle-ir-ai` 4.65.0
or later on 4.34.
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

- `scan`, `taint_paths` and `attack_surface_summary` answers have a `coverage`
  object: `complete`, `filesFound`, `filesAnalysed`, `reasons` and `notAnalysed`.
  A file that failed, timed out or could not be read, a folder that could not be
  read, and the files past the limit of 10,000 were left out without a word. For
  one file, the numbers are those of its folder, and `complete` is false when that
  file was not analysed.

### Fixed

- A cached call no longer walks the project tree twice. Since 1.2.2 each call
  listed the tree once for source files and again for `*.properties` and
  `*.plist` files, which made cached calls about 46% slower on a tree of 2,234
  source files. One walk now collects both. Answers and cache invalidation do
  not change.
- A project scan gives the same findings on a busy and on an idle machine: the
  cross-file phase has no time limit unless `crossFileBudgetMs` sets one. The
  default was 5 minutes. A very large project can now take longer.
  (cogniumhq/cognium-dev#1993)

## [1.2.2] - 2026-12-27

Tested against `circle-ir` **4.32.0** (pin moved from 4.30.2) and `circle-ir-ai`
**4.62.0**. No tool, input or output schema changes. This is a new circle-ir
**minor**: an optional tool module built against circle-ir 4.30 (`circle-ir-ai`
4.60.x, 4.61.0) is refused at load by this release; use `circle-ir-ai` 4.62.0 or
later on 4.32.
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

### Fixed

- `scan` and the tools that share its analysis now forward the tree's
  `*.properties` and `*.plist` files to the engine as `resources`, the way
  `cognium scan` does (cognium-mcp#134). A pass that resolves a config-held
  value sees it: OWASP BenchmarkJava's `hash` cases, which read the algorithm
  from `benchmark.properties`, report `weak-hash` (CWE-328) through MCP as they
  do through the CLI. Credentials in those files are reported too, as in the
  CLI. An edit to one of them invalidates the cached analysis. Directory roots
  only; a file over 1 MB is ignored. Scan results can differ on trees that
  hold such files.

## [1.2.1] - 2026-12-24

Tested against `circle-ir` **4.30.2** (pin moved from 4.29.0) and `circle-ir-ai`
**4.60.0**. No tool, input or output schema changes. This is a new circle-ir
**minor**: an optional tool module built against circle-ir 4.29 (`circle-ir-ai`
4.59.x) is refused at load by this release; use `circle-ir-ai` 4.60.0 or later on
4.30. circle-ir 4.30 changes analysis results, so scan results can differ:
`env_input` taint findings (environment variables, system properties) are capped
by sink (at most high into command or code injection, medium elsewhere); Java
drops proximity-only pairings, binds fewer calls on imported classes by name, and
declares records; JS/TS fixes several false positives (Redis/Memcached reads as
`db_input`, environment option objects, one-line `try/catch`, a `..`-only guard
before `path.join`); cross-file flow steps name their file; the C# `/bin/sh -c`
`ProcessStartInfo` true positive is critical and exploitable again. See the
circle-ir changelog.

## [1.2.0] - 2026-12-23

Tested against `circle-ir` **4.29.0** (pin moved from 4.28.0) and `circle-ir-ai`
**4.59.0**. A minor: one new tool (`diff_stable_ids`) and new optional output
fields on `list_entry_points`; no existing field is removed or changed. circle-ir
4.29.0 is a new **minor**: an optional tool module built against circle-ir 4.28
(`circle-ir-ai` 4.57.x and 4.58.x) is refused at load by this release; use
`circle-ir-ai` 4.59.0 or later on 4.29. circle-ir 4.29.0 changes analysis results
(fewer SSRF and C# false positives, `path_kind` on findings, real per-method
cyclomatic complexity, BCL formatters on file or pipe streams as CWE-502); see the
circle-ir changelog.

### Added

- **`diff_stable_ids`**: two checked-out trees compared by stable declaration
  id (`ids@0.1`), through circle-ir's `diffStableIds` with `detectMoves`:
  `changed[]` (body hash, `before` and `after`), `added[]`, `removed[]`,
  `moved[]` (`moved`, `renamed`, `moved-renamed`, `signature-changed`, with
  evidence), `renamed[]` (the `renamed` and `moved-renamed` pairs again),
  `moveCandidates[]`, a `summary` of every count, and `partialFiles`
  per side. Same inputs as `removal_reach` but `root_kinds`. TypeScript,
  JavaScript, Java, Python, Go. With an `outputSchema`; read-only.
- **`list_entry_points` serves the entry-point index** (`entry-index@0.1`),
  as `cognium entries -f json` gives it, beside the existing fields:
  top-level `scheme` and `entryIndexDigest` (the digest `find_dead_code`
  reports), and an `index` object with every entry by declaration id (`decl`),
  kind, certainty, `route { method, path }` and `mounts` for routes, `guards`,
  plus `summary`, `byCertainty`, `unresolvedRegistrations`, `partial`,
  `partialFiles`. A scan route that is the same registration gains `decl` and
  `certainty`. `index.entries` is cut at 500 (`index.truncated`). Where the index cannot be built, `indexUnavailable` says
  why. The input schema and every existing output field are unchanged.

One new tool, and new optional output fields on `list_entry_points`. No
existing field is removed or changed.

### Security

- **`COGNIUM_MCP_MODULES` takes only bare npm package specifiers** (#96):
  `pkg`, `@scope/pkg`, either with a subpath such as `/mcp`, following npm's
  rules for new names. A URL of any scheme (`file:`, `data:`, `http:`,
  `https:`, `node:`), an absolute or relative path, a `.` or `..` segment,
  whitespace, or a Node built-in name is refused before anything is imported,
  as an ordinary module refusal (stderr, `cognium/modules.refused`,
  `instructions`) that quotes the specifier. `none` and an empty value still
  load nothing. The variable is set only by whoever starts the server; no
  tool call or MCP request reaches it. This is defence in depth against a
  mistaken or hostile configuration. `checkModuleSpecifier` is exported.

### Listing

- **MCP Registry metadata** (`server.json`, not in the package): declares
  `COGNIUM_MCP_ALLOWED_ROOTS`, so a client that installs from the registry
  can ask for the directories to allow (Claude Desktop sends no MCP roots),
  and the Cognium icon. A script test keeps `server.json` equal to
  `package.json` (`name` = `mcpName`, package and version) and inside the
  registry's limits.

### Documentation

- **Set-up for five more clients**: VS Code (GitHub Copilot), Codex CLI,
  Gemini CLI, Zed and Cline, each in the format its own MCP docs give. None
  of those docs says the set-up shown sends MCP roots, so each example sets
  `COGNIUM_MCP_ALLOWED_ROOTS` (#57).
- A test holds every built-in tool count the READMEs state, and the plugin
  README's tool table, to `tools/list` (#57).

### Consumer Impact

- `list_entry_points` now builds the engine's call graph as well as the scan,
  so a call takes longer on a large tree. Its answer gains fields, and every
  existing field keeps its value.
- A `COGNIUM_MCP_MODULES` entry that is a path or URL to a module file no
  longer loads; it is refused and reported, and the server serves its
  built-in tools. Install the module as a package and name it instead.

## [1.1.5] - 2026-12-20

Tested against `circle-ir` **4.28.0** (pin moved from 4.27.0). No tool, input
or output schema changes. This is a new circle-ir **minor**: an optional tool
module built against circle-ir 4.27 (for example `circle-ir-ai` 4.53.0 to 4.55.x)
is refused at load by this release; use a module release built on 4.28.
circle-ir 4.28.0 adds the CWE-307 login rate-limit rule, resolves pnpm `catalog:`
specifiers and Maven `${property}` versions from parent poms, reports a file with
an over-long line (over 10 000 characters, blanked before parsing) as `partial`,
and carries analysis fixes, so scan results can differ; see the circle-ir changelog.

### Fixed

- **`describe_source` accepts `db_result`, `env`, and `file`** (#72). Those
  names were already the examples in the published `source_type` description,
  and they are aliases of the catalog categories `db_input`, `env_input`, and
  `file_input`. The catalog names still return the same patterns. A call with
  an alias reports the catalog name in `source_type`. The description text is
  unchanged: `verify-install --same-tools-as` treats any `inputSchema`
  difference as a major, and this is not one.

## [1.1.4] - 2026-12-11

Tested against `circle-ir` **4.27.0** (pin moved from 4.26.3). No tool, input
or output schema changes. This is a new circle-ir **minor**: an optional tool
module built against circle-ir 4.26 (for example `circle-ir-ai` 4.52.0) is
refused at load by this release; use a module release built on 4.27.
circle-ir 4.27.0 adds config-file secret scanning and noisy-rule gates and
carries analysis fixes (JS/TS `open_redirect` allow-lists, Java ldap/xpath and
`sendRedirect` guards, zod `safeParse` guards, `missing-guard-dom`), so scan
results can differ; see the circle-ir changelog.

## [1.1.3] - 2026-12-08

Tested against `circle-ir` **4.26.3** (pin moved from 4.26.1; same 4.26 minor,
so optional modules built on 4.26 still load). No tool, input or output schema
changes. circle-ir 4.26.2 and 4.26.3 carry analysis fixes (taint, entry points,
dead code, SBOM Maven versions), so scan results can differ; see the circle-ir
changelog.

## [1.1.2] - 2026-12-07

Tested against `circle-ir` **4.26.1** (unchanged pin). The tool list and every
published input schema are unchanged. One behavior change for callers: see
**Consumer Impact** under the `disabledPasses` fix below. Also in this release:
the package is published by the tag-based release workflow with npm provenance
(#92), and internal references were removed (#94, #95).

### Fixed

- **`scan` `disabledPasses` no longer ignores a finding rule_id** (#73). The
  engine disables an analysis pass by its pass name. A finding's `rule_id`
  can be a different string (`missing-x-frame-options` is emitted by
  `security-headers`), and passing that rule_id used to return a successful
  scan that still contained the finding. A finding rule_id, or any other
  value this engine does not disable, is now a validation error. When the
  scan emitted that rule_id, the error names the pass (`security-headers`).
  Otherwise it says to read the finding's `pass` field. Each finding
  includes `pass`. The published `disabledPasses` description is unchanged:
  `verify-install --same-tools-as` treats any `inputSchema` difference as a
  major, and this is not one.

  **Consumer Impact.** A `disabledPasses` entry that is a finding `rule_id`,
  or any other string the installed circle-ir does not disable, now returns
  `isError` instead of a scan result. Pass the finding's `pass` (for
  `missing-x-frame-options`, `security-headers`). Pass identifiers behave as
  before. A successful scan's findings gain `pass`.
- The Claude Desktop quick-start sets `COGNIUM_MCP_ALLOWED_ROOTS` and tells you to replace the example directory with your project directory (#71). The Claude Code and Cursor sections state that those clients supply MCP roots, and how to set the variable when they do not. No tool, input, or output schema changes. A client that sends no roots is still refused.

## [1.1.1] - 2026-12-01

Tested against `circle-ir` **4.26.1** (unchanged pin). No tool, input or output
schema changes.

### Changed

- The package description names `cognium`, the open-source checking engine, and says the server also runs as `cognium mcp`.
- New command name `cognium-mcp-server`. `mcp-server-cognium-dev` stays as an alias, so existing setups keep working.

## [1.1.0] - 2026-12-01

Tested against `circle-ir` **4.26.1** (the pin 1.0.2 shipped). Released
together with `cognium` 5.1.0, which pins this exact version: the CLI's
`deadcode`, `reach`, `depcalls`, `callers` and `callees` now print what these
tools' handlers return. **The tool list is
unchanged** (no input or output schema changes).

### Changed

- **`find_dead_code` and `removal_reach` read Java registering files** —
  `web.xml` / `web-fragment.xml`, `plugin.xml` / `fragment.xml`,
  `META-INF/MANIFEST.MF` and `OSGI-INF/**/*.xml` (circle-ir's
  `registrationFileKind`) — as the `cognium` CLI (and `cognium-dev` before it)
  always has. A class such a file registers (a servlet, a bundle activator,
  an extension, a DS component) is now an entry, so what it reaches is no
  longer reported `dead`. Same walk rules as `META-INF/services`; a
  registering file over 32 MiB is not read. Java trees without such files
  answer as before.

### Added

- The library exports the handlers behind the graph and navigation tools
  (`makeFindDeadCodeHandler`, `makeRemovalReachHandler`,
  `makeDependencyCallsHandler`, `makeFindCallersHandler`,
  `makeFindCalleesHandler`) and their limits, so a host can answer on its own
  door with the tool's own code.
- `GraphToolOptions.boundRegistrations` / `exportedPackages`: host options
  on the graph handlers for the CLI's Java flags `--bound-registrations` and
  `--exported-packages`. They are not tool inputs.

## [1.0.2] - 2026-12-01 (unpublished)

Tested against `circle-ir` **4.26.1**. No tool, input or schema changes. Released together with `cognium` 5.0.2, which depends on this exact server version and pins the same `circle-ir`. The optional module to pair it with is a `circle-ir-ai` built on circle-ir 4.26 (same minor as 1.0.1).

### Fixed

- **`circle-ir` pin 4.26.0 → 4.26.1** (exact). circle-ir 4.26.1 no longer reports a key part of a multi-part cache port as the cached value (`cache_poisoning`, cogniumhq/cognium-dev#1509).

## [1.0.1] - 2026-11-30 (unpublished)

Tested against `circle-ir` **4.26.0**. No tool, input or schema changes. Released together with `cognium` 5.0.1, which depends on this exact server version and pins the same `circle-ir`. The optional module to pair it with is a `circle-ir-ai` built on circle-ir 4.26 (the release train: `npm run check:train`).

### Changed

- **`circle-ir` pin 4.25.0 → 4.26.0** (exact). circle-ir 4.26.0 keeps raw values in the Python log value-shape check (cogniumhq/cognium-dev#1508).

## [1.0.0] - 2026-11-29

**Major: one output schema changes** (`analyze_dependencies.advisoryDb`, below); every other tool, input and schema is the same as 0.9.3, and the input changes are additive. Tested against `circle-ir` **4.25.0** (the pin 0.9.3 already shipped). Released together with
`cognium` 5.0.0, the one CLI, which lives beside the server in this repository
(`packages/cli`), depends on this exact server version and pins the same
`circle-ir`. The optional module to pair it with is a `circle-ir-ai` built on
circle-ir 4.25 (the release train: `npm run check:train`).

### Changed

- **`circle-ir` pin 4.23.0 → 4.25.0** (exact), the same pin as `cognium` 5.0.0 and `circle-ir-ai` 4.41.0.

### Added

- **`analyze_dependencies` reads npm projects** (#51). `ecosystems` takes
  `"npm"` beside `"maven"`; without it, npm is matched when the tree has npm
  manifests and an npm snapshot is present (else it stays in
  `coverage.notCovered`, as before). Per directory holding a `package.json`,
  best input first: a caller-named `resolved` file (new kinds
  `npm-package-lock`, `pnpm-lock`, `yarn-lock`); `pnpm-lock.yaml`, as one
  manifest per workspace importer with only what that importer reaches
  (circle-ir `parsePnpmLockImporterDependencies`); `package-lock.json` /
  `npm-shrinkwrap.json`; `yarn.lock`; else `package.json` (`declared`). Ranges,
  dist-tags and `unknown` versions are unresolved and never matched;
  `node_modules/` is never read. The npm snapshot is the new
  `advisory_dbs.npm` (default `<project_root>/.cognium/advisory/osv-npm`);
  `advisory_dbs.maven` is the same as `advisory_db`. Matches, the delta and the
  drift key on ecosystem and name. With npm in the answer `advisoryDb` is one
  entry per ecosystem (each with `ecosystem`); a Maven-only answer is unchanged,
  byte for byte. Every npm file is read only when its real path is in the tree,
  and `advisory_dbs` paths go through the allowed roots like every other path.
- **Breaking (why this is 1.0.0):** `analyze_dependencies`' output field
  `advisoryDb` is an object or, with npm in the answer, a list of one entry
  per ecosystem. A client that reads it as an object must accept the list.
  Its input changes are additive (`ecosystems` takes `"npm"`; optional
  `advisory_dbs`; new `resolved` kinds); a Maven-only answer is unchanged,
  byte for byte. `verify-install --same-tools-as` reports the schema change,
  which a major release allows.

### Fixed

- The README says sixteen of the seventeen built-in tools are
  `readOnlyHint: true` (it said thirteen); `refresh` is the one that is not
  (#57). A test now holds the README to the tool list.

## [0.9.3] - 2026-11-29

Tested against `circle-ir` **4.25.0** (was 4.23.0; 4.24.0 was not shipped in
a server release). The optional module to pair it with is `circle-ir-ai`
**4.41.0**, built on 4.25.0 (the release train: `npm run check:train`). A
patch from the 0.9.2 release commit: the pin moves and nothing else, so the
tool list and every schema are the same as 0.9.2.
`analyze_dependencies` reading npm projects (#52, on `main`) is still not in
this release.

### Changed

- **`circle-ir` pin 4.23.0 → 4.25.0** (exact). The engine's public API change
  is additive. Answers change with it (circle-ir CHANGELOG [4.24.0]):
  `find_dead_code` lifts a module or class to `may-be-live` when one of its
  members is not dead, and a module-level field follows its module; Python
  graph routes compose Django `include()` prefixes and take DRF verbs in place
  of `ANY`; JS/TS navigation follows `.call` / `.apply` / `.bind`; Java enum
  members are declared in `types`, method references are call sites, and
  calls in field initializers are attributed to `<clinit>` / `<init>`; Maven
  `${property}` versions declared in the same pom resolve, and pom comments
  are ignored; finding ids are stable across re-scans; and a set of Java and
  JS/TS taint fixes, among them `Class.forName` reported once, as
  `code_injection` (CWE-94), no longer also as `deserialization` (CWE-502).
  From circle-ir CHANGELOG [4.25.0]: a request value used as template source
  is reported as `template_injection` (CWE-1336), not `code_injection`
  (CWE-94), while unescaped output in a fixed template stays `xss`; there are
  new sink types `idor` (CWE-639) and `improper_type_validation` (CWE-1287);
  Flask IDOR and an untyped query value cast with `as string` are speculative.
  `@cognium/code-facts` 0.1.0 needs `circle-ir` `>=4.18.0`, so a single
  `circle-ir` is still installed.
- **Optional peer `circle-ir-ai` `>=4.34.0` → `>=4.41.0`.** A module built on
  another `circle-ir` minor is refused at load, so circle-ir-ai 4.34.0 to
  4.38.0 (on 4.23.0) and 4.40.0 (on 4.24.0) would silently drop the module's
  tools. **Upgrade circle-ir-ai to 4.41.0 together with the server.**

## [0.9.2] - 2026-11-20

Tested against `circle-ir` **4.23.0** (was 4.21.0; 4.21.1 and 4.22.0 are
skipped). The optional module to pair it with is `circle-ir-ai` **4.34.0**,
built on 4.23.0 (the release train: `npm run check:train`). A patch from the
0.9.1 release commit: the pin moves and nothing else, so the tool list and
every schema are the same as 0.9.1. `analyze_dependencies` reading npm
projects (#52, on `main`) is still not in this release.

### Changed

- **`circle-ir` pin 4.21.0 → 4.23.0** (exact). Answers change with it
  (circle-ir CHANGELOG [4.21.1], [4.22.0], [4.23.0]): new JS/TS passes
  (`prototype-pollution`, CWE-1321; `missing-auth-middleware`, CWE-862;
  `hardcoded-secret-argument`, CWE-798; `redos-regex-literal`, CWE-1333),
  cookie-sourced and `Class.forName` deserialization (CWE-502), value-checked
  Java XXE hardening, an HTML encoder no longer clearing SQL injection and
  other non-XSS sinks, and JS/TS sanitizer credit for SSRF allow-list
  wrappers, same-site redirect guards, fixed templates and `JSON.stringify`
  in logs. `@cognium/code-facts` 0.1.0 needs `circle-ir` `>=4.18.0`, so a
  single `circle-ir` is still installed.
- **Optional peer `circle-ir-ai` `>=4.32.0` → `>=4.34.0`.** A module built on
  another `circle-ir` minor is refused at load, so circle-ir-ai 4.32.0 or
  4.33.0 (both on 4.21.0) would silently drop the module's tools. **Upgrade
  circle-ir-ai to 4.34.0 together with the server.**

## [0.9.1] - 2026-11-15

Tested against `circle-ir` **4.21.0** (was 4.20.0). The optional module to pair
it with is `circle-ir-ai` **4.32.0**, built on 4.21.0 (the release train:
`npm run check:train`). A patch from the 0.9.0 release commit: the pin moves
and nothing else, so the tool list and every schema are the same as 0.9.0.
`analyze_dependencies` reading npm projects (#52, on `main`) is not in this
release.

### Changed

- **`circle-ir` pin 4.20.0 → 4.21.0** (exact). The engine's public API change
  is additive. Answers change with it (circle-ir CHANGELOG [4.21.0]): new JS/TS
  passes (`csrf-samesite-none-session`, CWE-352; `sensitive-data-in-log`,
  CWE-532), Java and JS taint fixes that add true positives and clear false
  positives, Maven reactor and Gradle multi-project resolved sets per module,
  and `facts@2` as the default fact schema. `@cognium/code-facts` 0.1.0 needs `circle-ir` `>=4.18.0`, so a
  single `circle-ir` is still installed. circle-ir 4.21.0's optional
  dependency is `apache-arrow` 21.2.0 (was 21.1.0).
- **Optional peer `circle-ir-ai` `>=4.31.0` → `>=4.32.0`.** A module built on
  another `circle-ir` minor is refused at load, so circle-ir-ai 4.31.0 (on
  4.20.0) would silently drop the module's tools. **Upgrade circle-ir-ai to
  4.32.0 together with the server.**

## [0.9.0] - 2026-11-08

Tested against `circle-ir` **4.20.0** (was 4.18.1; 4.19.0 is skipped). The
optional module to pair it with is `circle-ir-ai` **4.31.0**, built on 4.20.0
(the release train: `npm run check:train`). A minor: three new tools
(`analyze_dependencies`, `find_dead_code`, `removal_reach`), an `outputSchema`
and `structuredContent` on every tool, and path confinement by default (a
changed default, see Security). 4.20.0 still carries the advisory matcher,
Maven version order and declared-version reader that `analyze_dependencies`
uses.

### Changed

- **`circle-ir` pin 4.18.1 → 4.20.0** (exact). The engine's public API change is
  additive. Answers change with it: circle-ir 4.19.0 and 4.20.0 clear many
  false-positive classes and add true positives (circle-ir CHANGELOG), Java
  dead code is narrower (cognium-dev #1092, #1093), and `fileTimeoutMs` is now
  checked after each extraction phase (#1007), so a file that used to finish
  can time out. `@cognium/code-facts` 0.1.0 needs `circle-ir` `>=4.18.0`, so a
  single `circle-ir` is still installed. circle-ir 4.20.0 also declares an
  optional dependency, `apache-arrow` 21.1.0, so a default install now pulls it
  and its dependencies too; `npm install --omit=optional` leaves it out.
- **Optional peer `circle-ir-ai` `>=4.30.0` → `>=4.31.0`.** A module built on
  another `circle-ir` minor is refused at load, so circle-ir-ai 4.30.0 (on
  4.18.1) would silently drop the module's tools. **Upgrade circle-ir-ai to
  4.31.0 together with the server.**

### Security

- **Every path argument is confined to allowed roots, by default** (#37).
  Before, every path-taking tool read any absolute directory on the host and
  followed a symlink out of a project; mounted over HTTP with
  `createHandler()`, a token holder could read text from any directory on the
  server's host. Now every path argument of every tool, floor and module, is
  checked before the tool runs: a `..` segment is refused, a Windows-style path
  on a POSIX host (a UNC path on Windows) is refused, and everything else is
  resolved with `realpath` and refused outside the roots, so a symlink cannot
  escape. The roots are the client's MCP roots and `allowedRoots` (on
  `buildServer`, `createServer`, `createHandler`), else
  `COGNIUM_MCP_ALLOWED_ROOTS` — never the working directory (next entry).
  `'*'` as either is the explicit opt-out. `ToolContext.allowedRoots` carries
  the real roots to modules.

  **This changes a default.** A call that used to read a directory outside the
  allowed roots is now refused with `isError` and one line naming
  `COGNIUM_MCP_ALLOWED_ROOTS`. `buildServer()` with no options is confined
  too; it used to be unconfined. `dependency_calls` no longer reads
  `~/.m2/repository` unless that is inside a root (its `note` says so). Clients
  that send no MCP roots, such as those that start servers in `/` (Claude
  Desktop on macOS), must set `COGNIUM_MCP_ALLOWED_ROOTS`.

- **Every file read is confined, there is no implicit root, and the client's
  MCP roots are honoured** (S5). The confinement above had gaps before it
  shipped. `analyze_dependencies`' `resolved[].applies_to` was not checked, so
  the tool read build files (`pom.xml`, `effective-pom.xml`, Gradle lockfiles,
  `dependency-*.txt`) in any directory on the host. Files the tool finds on its
  own inside a tree (those, advisory records and the default `advisory_db`)
  were read through symlinks that led out of it. With no root configured, the
  server fell back to the working directory, which some clients set to `/` or
  `$HOME`, so it confined nothing. And the client's MCP `roots` were ignored.
  Now:

  - **Every file read stays inside the roots.** `applies_to` is checked like
    every other path argument and must lie inside its own tree. A nested
    relative path is checked against every tree of the call, so a
    baseline-side `resolved[].path` is checked against `baseline_root` too. A
    file a tool finds inside a tree is read only when its real path is still
    inside that tree; one that is a symlink out reads as no file.
  - **The allowed roots are the client's MCP roots** when it declares the
    `roots` capability. They are asked for on every call: `roots/list` on a
    2025-era connection; on the 2026-07-28 revision, an `input_required`
    result whose `inputRequests["cognium/roots"]` is a `roots/list` request.
    Where roots are also configured (`allowedRoots`, else
    `COGNIUM_MCP_ALLOWED_ROOTS`), the client's roots only narrow them, to the
    part inside both. Client roots never widen configured roots. Over HTTP
    (`createHandler()`) they never stand in for them, because a remote
    client's roots name its own machine's directories.
  - **No implicit root.** With no configured root and no client roots, every
    path-taking tool refuses with one line naming `COGNIUM_MCP_ALLOWED_ROOTS`,
    whatever directory the server was started in. A client that declares
    `roots` but fails `roots/list` gets the configured roots, or that refusal.
  - New option `clientRoots: 'narrow' | 'establish'` on `buildServer`,
    `createServer` and `createHandler`. The default is `'narrow'`; the stdio
    binary uses `'establish'`, where the client's roots are the roots by
    themselves. `ToolContext.allowedRoots` is the roots of the call in
    progress, and is `undefined` only when that call is unconfined.
    `resolveAllowedRoots()` takes no working directory and returns
    `undefined` when nothing is configured. `rootPathsFromList()` and
    `effectiveGuard()` are exported.

  **Consumer Impact.**
  - A client that sends no MCP roots, run without
    `COGNIUM_MCP_ALLOWED_ROOTS`, now gets `isError` from every path-taking
    tool. Before this change, those tools read the working directory. Set
    the variable in the client's `env`.
  - On a tree where a build file, lockfile, `dependency-*.txt`,
    `effective-pom.xml` or advisory record is a symlink that leads out of the
    tree, `analyze_dependencies` answers as if that file were absent. Before
    this change, it read the file. The answer has fewer `dependencies[]` and
    `matches[]`, and a `resolution[]` row comes from the next input in order.
    An `applies_to` outside its tree, or a default `advisory_db` that is a
    symlink out of the tree, is now an error.
  - A module that reads `ctx.allowedRoots` while registering gets the
    configured roots, not those of a call. Read it at call time.

### Added

- **`analyze_dependencies` reads Eclipse/Tycho target platforms** (`*.target`).
  On a Tycho build the third-party versions are `<location type="Maven">`
  entries of a target definition, not pom `<dependency>` rows, so a tree such
  as iDempiere's `org.idempiere.p2.targetplatform` resolved to no third-party
  coordinate and matched no advisory. Every `*.target` file with a Maven
  location is now a manifest of its own in `resolution[]` (`kind: "declared"`,
  `transitive: false`); its coordinates (flat and `<dependencies>` forms) carry
  `declared.origin: "target-location"` with the target file as `file`. Comments
  and CDATA are ignored, other location types are skipped, and a `${…}`
  version is `unknown` (counted in `unresolved`, never matched). The rules are
  circle-ir's `parseTychoTargetDependencies` (cognium-dev #1077), read here
  until a released `circle-ir` exports it.

  **Consumer Impact.** On a tree with `*.target` files, `resolution[]` gains
  one row per target file, `dependencies[]` and `matches[]` gain the target's
  coordinates, and `declared.origin` takes the new value `"target-location"`.
  A consumer that lists the known `origin` values should add it. Trees without
  a `*.target` file answer as before, byte for byte.

- **`analyze_dependencies`**, a new built-in tool (deterministic, offline,
  read-only, closed-world, with an `outputSchema`). Resolves a Java project's
  manifests (Maven, Gradle) to their dependency sets — from a Gradle lockfile
  or Maven `dependency:tree` / `dependency:list` output when present, else the
  build file — and matches them against an OSV advisory snapshot the caller
  supplies (default `<project_root>/.cognium/advisory/osv-maven`). With
  `baseline_root`, adds the advisories a change removed, added and left, and
  the dependency drift. The snapshot is indexed once per content (digest) per
  process. Its path arguments (`project_root`, `baseline_root`, `advisory_db`,
  `resolved[].path`, `resolved[].applies_to`) are confined to the allowed roots
  like every other tool's, and so is every file it finds in a tree (S5).
  Fifteen built-in tools.

- **Every tool declares an `outputSchema` and returns `structuredContent`**
  (#38). `dependency_calls`, `analyze_dependencies`, `find_dead_code` and
  `removal_reach` already did; the other thirteen now do too (`src/tools/output-shapes.ts`). `textResult` builds
  `structuredContent` by parsing the JSON text it just wrote, so the two are
  the same object and a field left `undefined` is absent from both. The schemas pin each tool's
  top-level envelope and leave nested engine objects open. Error results are
  unchanged: text only, `isError: true`.

  **A minor, not a major.** No tool's `inputSchema` changed and the text
  result is byte-identical; a client that ignores `outputSchema` sees only the
  new `structuredContent` field. The install check counts a first
  `outputSchema` on a tool that had none as an addition (#47). The install
  check also reads `tools/list` across several stdout chunks now: with every
  schema declared the reply is past the 64 KiB pipe buffer. From here on
  these envelopes are API: removing or changing one is a major.

- **A refused optional module is visible to the MCP client** (#26), not only on
  stderr. `capabilities.experimental["cognium/modules"]` lists the installed
  `circle-ir`, the modules that loaded and the modules that were refused, each
  refusal with its reason and, for a version-skew refusal, the `circle-ir` the
  module was built against (`builtAgainst`) next to the one the server pins
  (`installed`). When anything was refused, `instructions` says so in one
  paragraph. Both are in the `initialize` result and in `server/discover`. A
  module that throws while registering is reported the same way.
  `buildServer()` takes `refusals`; `createServer()`, `createHandler()` and the
  stdio binary pass the loader's. No tool or schema changed.

- **`find_dead_code`** — per declaration, the engine's `dead-code@0.1` fact:
  `live`, `may-be-live` (with reasons) or `dead`, the shortest strong and weak
  paths from an entry, unresolved sites, `partialFiles`, and `reachedByTest`.
  Inputs `project_root`, `language`, `root_kinds[]`, `verdicts[]`, `limit`.
- **`removal_reach`** — for two checked-out trees (`project_root` = head,
  `baseline_root` = base), every removed declaration with what reached it at
  the base (`removal-reach@0.1`); moves and renames listed apart in `moved[]`;
  `partial[]` and `partialFiles` for files that did not parse at either pin.
- Both build the engine's graph for **TypeScript / JavaScript, Java, Python or
  Go** (`buildTsCallGraph`, `buildJavaGraph`, `buildPythonGraph`,
  `buildGoGraph`), in one output shape. `language` picks the graph; by default
  the only family present is used, and a tree holding more than one is asked
  to say which.
- Both apply **the rule `no-inferred-edge-decides@0.1`**. Each fact gets a
  `decision`, and an inferred edge neither proves code live nor proves it
  dead:
  - `reachable` on a strong path;
  - `unreachable` only with no path of any kind from a non-empty root set,
    nothing unresolved and no unparsed file that could reach it;
  - `undecided` otherwise.

  `because` lists the facts the outcome rests on. `removal_reach` also leaves
  a removal `undecided` when its file did not parse at the head, and sums the
  change up in `decisions.allUnreachable`: `true`, `false` or `null`.
- Both return the evidence the decisions are read against. `entrySet` holds
  the roots used: kinds, certainty, places and a digest. `scope` holds the
  files read and the directories skipped.
- Both validate their input and answer with one line and `isError` for:
  - an empty `root_kinds` or `verdicts`;
  - a language with no files under a root;
  - overlapping or identical roots (`removal_reach`);
  - a tree of 50,000 files or more.
- Both carry `engine: { package: "circle-ir", version }`, because the engine's
  schemes do not name the version that computed them. Every field the engine
  returns is passed through unchanged; the envelope, `decision`, `entrySet`,
  `scope`, `decisions` and truncation are the server's. Both declare an
  `outputSchema` and return `structuredContent`; both are read-only and local.
  The `META-INF/services` walk does not follow symlinks.

## [0.8.1] - 2026-11-01

Tested against `circle-ir` **4.18.1** (was 4.16.1). The optional module to pair
it with is `circle-ir-ai` **4.30.0**, built on `4.18.1` (the release train:
`npm run check:train`). A patch: no tool added, removed or renamed, and no
schema changed.

### Changed

- **`circle-ir` pin 4.16.1 → 4.18.1** (exact). 4.18.1 carries
  `dependencyCalls`, the engine `dependency_calls` reads, and the OWASP
  Benchmark gains of cognium-dev #1041.
- **`@cognium/code-facts` 0.1.0 is an exact dependency**, no longer an optional
  peer. It needs `circle-ir` `>=4.18.0`, which the new pin meets, so a single
  `circle-ir` is installed. `dependency_calls` now works out of the box.
- **Optional peer `circle-ir-ai` `>=4.17.0` → `>=4.30.0`.** A module built on
  another `circle-ir` minor is refused at load, so circle-ir-ai before 4.30.0
  (on 4.16.1 or older) would silently drop the module's tools. **Upgrade
  circle-ir-ai to 4.30.0 together with the server**: npm upgrades a caret-ranged
  circle-ir-ai to 4.30.0, and refuses an exact older pin with `ERESOLVE`.

### Fixed

- `dependency_calls`' refusal no longer says code-facts is unpublished, and the
  README's tool count says fourteen built-in tools, not eleven.

## [0.8.0] - 2026-10-31

Tested against `circle-ir` **4.16.1** (unchanged). The optional module to pair
it with is still `circle-ir-ai` **4.29.0**, built on `4.16.1`. A minor because
one tool is added; no tool was removed or renamed and no input schema changed.

`@cognium/code-facts` stays an **optional peer** in this release. Its 0.1.0
depends on `circle-ir` `>=4.18.0`, so as an exact dependency it would install a
second `circle-ir` beside the pinned 4.16.1. It becomes an exact dependency in
the release that moves the pin to 4.18, once a `circle-ir-ai` built on 4.18 is
published (the release train requires it).

### Added

- **`dependency_calls`**: for a Maven dependency
  bump, every call site that lands on the artifact, the tests that reach each
  one, and the sites that cannot be ruled in or out, in the shape of
  `cognium-dev depcalls -f json`. Inputs `project_root`, `artifact`
  (`groupId:artifactId[:version]`), `language` (`java`), `jar_path`,
  `maven_repo_dir`, `limit`; declares an `outputSchema` and returns
  `structuredContent`. Read-only and local. Computed by
  `@cognium/code-facts` `runDependencyCalls` (0.1.0 or later), an **optional
  peer**: install it beside this package to use the tool, which answers one
  line while it is missing.
- `buildServer({ allowedRoots })`: directories a path argument must lie in,
  read by `dependency_calls` (absent: unconfined, as before).

### Security

- Production dependency audit (#40): `@modelcontextprotocol/server` 2.4.0 and
  `zod` 4.6.7.

## [0.7.0] - 2026-10-17

Tested against `circle-ir` **4.16.1**. The optional module to pair it with is
`circle-ir-ai` **4.29.0**, built on `4.16.1`. **No tool was added, removed or
renamed; no input schema changed.** A minor because `find_callers` and
`find_callees` answers carry new fields, passed through from the engine.

**`circle-ir` 4.16.0 is skipped.** 4.16.1 fixes four of its regressions: Java
analysis of large classes back to 4.15 speed (a class that took 638 s takes
under a second), `java.lang.Character` predicates are not an
`external_taint_escape`, a C# field written through a sanitizer in another
method is credited, and a C# `Array.IndexOf` / `== -1` guard over a
`static readonly` literal array is credited.

**`circle-ir` moves to a new minor, so an optional module must move with it.**
A module built against `4.15` (such as `circle-ir-ai` `4.28.0`) is refused at
load on `4.16` by design, which would leave the extended and commercial states
with the built-in tools only. Release order: `circle-ir` 4.16.1, then
`circle-ir-ai` 4.29.0, then this package.

### Added

- **Callers per overload** (`circle-ir` 4.16.1): a `symbol` may carry a
  parameter list — `com.acme.Repo.find(Long,String)`, `()` for none,
  `String...` for varargs, `<init>(…)` for a constructor — and each call binds
  to the overload the compiler would choose, only where the argument types make
  that certain. Answers carry `signature`; a query without a parameter list on
  an overloaded method gets its answers grouped per overload, with `overloads`
  counts and a `note`. A call that cannot be bound to one overload is
  `unresolved` with the new reason `overload-ambiguous` and its `candidates`. A
  method with one declaration answers exactly as before.
- **Callers through dispatch** (`circle-ir` 4.16.1): a call through a supertype or
  interface declaration that the queried method overrides, and a call to an
  override of it, are answered `polymorphic` with
  `via: { member, relation: 'supertype' | 'override' }`; `super.m()` binds to
  the superclass's member.
- The `find_callers` description names the parameter-list form, `via` and
  `overload-ambiguous`.

### Changed

Answers from the other tools move with the engine (`circle-ir` 4.16.1), across
Java, C#, JS/TS, Python, Go and Rust. Among them:

- **More reported**: Spring `ResponseEntity.ok().body(x)` xss; C#
  `ProcessStartInfo` command injection through `FileName`, `Arguments` and
  `ArgumentList.Add` behind a shell; C# taint across files in arrays,
  container fields and fields set from parameters; flows through Java
  arraycopy, 2-D arrays and `ArrayList`, wrapped multi-line statements, and
  assignments inside JS/TS blocks and Python `if` arms; typed GraphQL resolver
  maps and typed Express requests; AWS Lambda handlers. Same-file helpers that
  only trim or case-fold are no longer credited as sanitizers (Java, JS/TS,
  Python, Go), and several `log_injection` credits that strip only one of CR
  and LF are dropped.
- **False positives cleared**: C# taint killed by reassignment to a literal;
  C# sinks whose every in-project caller passes a constant; C# cross-file
  forwarders decided by the sink at the end of the chain; Java
  `MessageFormat.format` / `String.format` as `external_taint_escape`; Java
  `Random` parameters as weak-random; Go constant-pattern `MatchString` and
  const-bounded sizes; Rust literal-equality guards, non-HTML `.body(x)` and
  `serde_json::Value` deserialization; Python owner-only password files.

## [0.6.4] - 2026-10-15

Tested against `circle-ir` **4.15.0**. The optional module to pair it with is
`circle-ir-ai` **4.28.0**, built on `4.15.0`; a module built against `4.14`
(such as `4.26.0` or `4.27.0`) is refused at load on `4.15` by design. **No tool
was added, removed or renamed; no input or output schema changed.** Answers
change, mostly toward fewer false positives:

- **New sources and sinks** (`circle-ir` 4.15): Express handlers that
  destructure the request (`({ query }, res)`) and GraphQL resolver-map
  arguments are sources; Spring `@RestController` / `@ResponseBody` handlers
  that return request input in an HTML string are xss sinks; `loadClass` on a
  context, class or system class loader is a code-injection sink.
- **False positives cleared** (`circle-ir` 4.15): `fetch` to a `const` literal
  origin is not ssrf; a `RegExp` built only from const string literals is not
  redos; `JSON.stringify`, `qs.stringify`, C# dictionary lookups and one-way
  hashes are not an `external_taint_escape`; a length, count or boolean test
  of tainted text carries no taint; outbound `URLConnection` / `Socket` writes
  are not xss.
- **Sanitizer and guard credit follows the arguments** (`circle-ir` 4.15):
  Java `replace` / `replaceAll` credit depends on what is stripped, and a
  canonical-path `startsWith` guard counts only when the base ends with a
  separator (the CVE-2022-23457 prefix bypass is reported).

## [0.6.3] - 2026-10-11

Tested against `circle-ir` **4.14.1**. The optional module to pair it with is
`circle-ir-ai` **4.26.0**, built on `4.14.1`; a module built against `4.13`
(such as `4.23.0`) is refused at load on `4.14` by design. **No tool was added,
removed or renamed; no input or output schema changed.** Answers change in
several languages:

- **Flows that were missed are found.** Java `exec(cmd + tainted)` reports when
  `cmd` is a local string constant (`circle-ir` 4.14.1, #627); a concatenation
  of constants only stays clean. A destructured TypeScript function parameter
  (`{ id }`, nested, or with a default) carries taint (4.14.1, #664).
- **More sinks and sources are known** (`circle-ir` 4.14): Go `database/sql`
  context, transaction and prepare calls are SQL sinks (#583); C#
  `new BinaryFormatter().Deserialize(x)` and the other inline-created
  formatters are CWE-502 sinks (#630); Java `JarEntry.getName()` is an
  archive-entry source, as `ZipEntry.getName()` already was (#620); Java
  `new CpsFlowExecution(script)` is reported as code injection, CWE-94 (#619).
- **More hardcoded credentials are reported** (`circle-ir` 4.14): AWS temporary
  STS keys (`ASIA…`, #648) and Stripe test-mode secret and restricted keys
  (`sk_test_`, `rk_test_`, #576). Short and placeholder bodies stay quiet.
- **A JS/TS response call with no arguments is not an xss sink**
  (`circle-ir` 4.14, #629), so `res.status(400).end()` is not reported;
  `res.end(x)` and `res.send(html)` still are.
- **One over-long line no longer drops the rest of the file** (`circle-ir`
  4.14, #593). A line over 10 000 characters is blanked and every other line is
  analysed; a file that is a single minified line stays empty.

## [0.6.2] - 2026-10-08

Tested against `circle-ir` **4.13.2**. The optional module to pair it with is
`circle-ir-ai` **4.23.0**, built on `4.13.2`; a module built against `4.12`
(such as `4.21.0`) is refused at load on `4.13` by design. **No tool was added,
removed or renamed; no input or output schema changed.** Answers change for C#
and, in one case, JavaScript/TypeScript:

- **C# taint is scoped to the declaring method** (`circle-ir` 4.13, #548). A
  source reaches a sink in another method only through a class field or a
  return value; same-named variables in sibling methods no longer leak.
- **More C# sanitizers and guards are credited** (`circle-ir` 4.13, #518, #520,
  #579, #643): same-file helpers that only return sanitized values,
  `HtmlEncoder.Default.Encode`, `SecurityElement.Escape`, LDAP escapes,
  dominating allowlist checks, and fixed-host ssrf URLs. Credit is per method,
  follows the last assignment, and covers only its own operand, so
  `Encode(a) + b` still reports `b`.
- **C# flows that were missed are found**: a plain reassignment `s = q;`
  carries taint, a literal in one `switch` arm or `if` branch no longer erases
  a sibling's taint (also multi-line `if`/`else` in Java and Go), and constant
  `if` conditions are evaluated.
- **A tainted argument must reach the callee's sink** (C#): passing a tainted
  value to a method no longer reports every sink in it.
- **A JS/TS `switch` whose arms assign only literals is constant**
  (`circle-ir` 4.13.1), so `exec(cmd)` after such a `switch` is not reported.

On the engine's Juliet C# 1.3 run, method-level TPR / FPR goes to 100% / 0%
across variants; OWASP BenchmarkJava, SecuriBench Micro and Juliet Java are
unchanged.

## [0.6.1] - 2026-10-08

Tested against `circle-ir` **4.12.0**. The optional module to pair it with is
`circle-ir-ai` **4.21.0**, the first release built on `4.12`; a module built
against `4.10` is refused at load on `4.12` by design. **No tool was added,
removed or renamed; no input or output schema changed.** Answers do change,
because the engine's analysis changed:

- **Flows whose only source is a bare function parameter are dropped**
  (`circle-ir` 4.11, #292). Java and C# entry points, route-decorated handlers
  and lines that also carry a real source are exempt. To keep them, pass
  `disabledPasses: ["param-source-flow-gate"]` to `scan`.
- **Java `response.getWriter()` writes report xss as a taint flow, not a
  finding** (`circle-ir` 4.12, #585, #600). The pattern no longer flags writes
  of constants or encoded values; where the value is tainted, `scan` lists the
  xss under `flows` instead of `findings`.
- **More Java taint is followed** (`circle-ir` 4.12): taint assigned in a
  `switch` case, `PrintWriter.format`/`printf` at every argument,
  `Properties.getProperty` as a source, and servlet handlers behind an
  in-project base class treated as entry points.
- **A Python `for` target bound from a tainted iterable emits a source**
  (`circle-ir` 4.11, #493).

## [0.6.0] - 2026-10-03

Tested against `circle-ir` **4.10.0**. **No tool was added, removed or renamed;
no input or output schema changed; no answer changed.** A minor because the
repository ships a new Claude Code plugin feature beside the server, not because
the server's surface moved — the publish gate's `tools/list` comparison against
the previous release passes unchanged.

**Added — the `find_callers` suggestion, in the Claude Code plugin.** After a
`Read` or `Grep` whose output names a Java method declaration, the plugin adds
one line of context suggesting `find_callers` for that method, with the symbol
filled in, **once per method per session**. It only suggests: it calls no tool,
runs no analysis, reads no file, changes nothing and blocks nothing. It can be
turned off from `/config` (**Suggest find_callers after reading Java**) or with
`COGNIUM_SUGGEST_FIND_CALLERS=off`.

**Why.** The navigation tools are listed in the session, but their descriptions
are fetched on demand, so wording cannot prompt a choice the agent has not looked
up; naming the tool, with the symbol filled in, is what prompts it. No accuracy
claim is made in either direction.

**Fixed, before it shipped.** The method pattern captured a **constructor** as a
method name — `public AttackResult(` has a modifier and a name and no return
type — so on a real file it offered to find the callers of the class. Requiring a
return type keeps constructors out. Found end to end, against the file whose
constructor is declared above its first method.

## [0.5.1] - 2026-10-03

Tested against `circle-ir` **4.10.0**. **Tool descriptions only.** No tool was
added, removed or renamed; no input or output schema changed; no behaviour
changed. The two navigation tools now open with the question each answers and
say to call them before grepping for callers, because agents did not reliably
reach for them when the question was exactly theirs.

The change is kept because it costs nothing and describes the tools more
accurately, not because it was shown to change which tool an agent picks.

## [0.5.0] - 2026-10-02

Tested against `circle-ir` **4.10.0** (range `4.10`) and MCP SDK v2
(`@modelcontextprotocol/server` **^2.2.0**), with the optional module
`circle-ir-ai` **4.19.0**. Two tools are added. No tool was removed or
renamed, and what every existing tool accepts and returns is unchanged.

**`circle-ir` moves to a new minor, so an optional module must move with it.**
A module built against `4.9` is refused at load on `4.10` by design, which
would leave states 1 and 2 with none of their tools. Release order therefore
matters: `circle-ir` 4.10.0, then `circle-ir-ai` on 4.10, then this package.

### Added
- **`find_callers` and `find_callees`** — who calls a method, and what a
  method calls, over `circle-ir`'s navigation index. Java today; the tools
  report `unsupported-language` for a file in a language the index does not
  resolve rather than guessing.

  Every answer carries a **tier**: `exact` (the receiver's static type was
  known and the target was unique in it), `polymorphic` (dispatch is open,
  with every candidate body listed and the declaring member as the target),
  or `inferred` (bound by the method name alone). `inferred` is a floor and is
  never promoted; it is also never produced when a receiver's type *is* known
  and lacks the method, which on a 405-file Java repository was 78 of 147
  name-only "callers" of a single method.

  Every call site that could not be resolved carries a **reason** from a
  closed vocabulary — `external`, `dynamic`, `generated`, `parse-error`,
  `unsupported-language`, `unknown` — so an unresolved count can be read
  rather than guessed at. Every answer states its **denominator**: files
  searched, languages, and the directories deliberately skipped. A list cut to
  `limit` reports `truncated` with the real total.

  Both tools accept either a `symbol` or a `site`. A site is
  `{file, line, method_name}` and not a column, because a chained expression
  reports several calls at one line and column — `b.of().step("a").done()` is
  three calls at one position — so the method name is what completes the key.

  Both are `readOnlyHint: true`, `openWorldHint: false`, and every successful
  response says `provenance: deterministic`. No model is consulted.

  When no answer is `exact`, the response carries a `nextStep` line saying
  what to do instead — inspect the candidates, check a receiver, or reach for
  a language server. It sits in the server's envelope, not inside the answer,
  because it is advice rather than a fact about the code.

### Measured

  The navigation tools were evaluated against compiler-backed ground truth: a
  sample of call sites in WebGoat, each site's callee resolved by the Eclipse
  JDT compiler, with a pinned `ripgrep` answering the same queries as a
  baseline. Java only. Every figure below carries its denominator.

  - **`exact` precision: 100 %** — of the 142 `exact` answers that landed on a
    site the compiler had resolved, 142 named the compiler's callee and none
    contradicted it.
  - **An `inferred` hit is not evidence of a call.** It is a name that matched
    with no receiver type to confirm it, and the baseline is the measure of
    what that is worth: a plain name match was right **60.6 %** of the time on
    this sample. An `inferred` hit is a lead to check, and the tool will not
    promote it.
  - **Recall over sites whose target is declared in the repository: 79.6 %.**
  - **Recall over all sampled sites: 34.1 %**, against the baseline's
    **92.3 %** — and capped at **39.8 %** for any tool answering from an index,
    because only 186 of the 467 sampled sites have a target declared inside the
    repository. That row's two columns answer different questions and should
    not be read as one comparison.

### Changed
- The server's own cache keeps a navigation index per project, separately
  from the scan analyses. It asks the engine for more (the extra type
  information that makes a Java `record` visible) and for less (no cross-file
  taint phase, which navigation does not read), so a caller asking "who calls
  this" does not pay for taint analysis it will not use.

## [0.4.0] - 2026-10-02

Tested against `circle-ir` **4.9.29** (range `4.9`) and MCP SDK v2
(`@modelcontextprotocol/server` **^2.2.0**). No tool was added, removed or
renamed, and what each tool accepts and returns is unchanged.

### Added
- **The server speaks MCP revision 2026-07-28**, next to the revisions it
  already spoke. A client of the newer revision opens with `server/discover`
  and puts its protocol version, identity and capabilities on every request;
  results carry `resultType`, and the server's identity is in the result's
  `_meta`. A client that opens with `initialize` is served exactly as before.
  The era is chosen per connection over stdio and per request over HTTP, from
  the same server.
- **`createHandler()`** — the server as a web-standard HTTP handler:
  `handler.fetch(request)` returns the response. It builds a fresh server per
  request, serves both eras from one endpoint, and resolves the optional
  modules and the licence state once per process. This is what an HTTP host
  should mount.

### Changed
- **The MCP SDK moves from `@modelcontextprotocol/sdk` 1.x to the v2 packages**
  (`@modelcontextprotocol/server`, `@modelcontextprotocol/core`). The 1.x line
  has no release that speaks 2026-07-28.
- **The stdio binary serves through the SDK's era-aware entry**, so one process
  answers either kind of client. The bin name and its arguments are unchanged.

#### Consumer Impact
Each of these changes what a client sees without an error at the point of
change, on the 2025-era protocol as well as the new one.

- **Tool input schemas declare JSON Schema 2020-12, not draft-07.** The
  `$schema` of every `inputSchema` in `tools/list` changes from
  `http://json-schema.org/draft-07/schema#` to
  `https://json-schema.org/draft/2020-12/schema`. The schemas are otherwise
  identical, key for key: what a tool accepts has not changed. A client that
  compiles `inputSchema` with a validator that only knows draft-07 will refuse
  the new `$schema` and has to move to a 2020-12 validator or drop the keyword.
- **A call to a tool that does not exist is a JSON-RPC error**, `-32602` with
  `Tool <name> not found`. It was a normal result with `isError: true`. A client
  that looked at `result.isError` to detect an unknown tool gets an error
  response instead and has to handle it there.
- **Error text loses its `MCP error -32602: ` prefix.** A tool called with
  arguments that do not match its schema still returns a result with
  `isError: true`; the message now starts `Input validation error: …`. Match on
  the structure, not on the old prefix.
- **`createServer()` connected to a transport of your own serves the 2025-era
  protocol only.** That is what it did before, so nothing breaks; but a host
  that wants to serve 2026-07-28 has to mount `createHandler()` instead.
- **A tool module is registered on the v2 SDK's `McpServer`.** A module built
  against the 1.x SDK still loads and its tools still work — `registerTool` is
  called the same way — but its types no longer line up with this package's
  `ToolModule`. `circle-ir-ai/mcp` needs a release built on the v2 SDK for a
  host that type-checks the two together.

## [0.3.0] - 2026-10-02

Tested against `circle-ir` **4.9.29** (range `4.9`), MCP SDK **^1.30.1** and the
`circle-ir-ai/mcp` module **4.17.0**. No tool was removed or renamed and no
input schema changed.

### Added
- **Every tool declares annotations.** Ten of the eleven tools declare
  `readOnlyHint: true`; all declare `destructiveHint: false`,
  `idempotentHint: true` and `openWorldHint: false`. They read the project they
  are pointed at and nothing else: no file is written or deleted and nothing
  leaves the machine. `refresh` declares `readOnlyHint: false` — it touches no
  file, but it drops entries from the server's in-memory cache, which is a
  change of state. A test holds the read-only claim to what a call does: after
  every tool has run, the analysed project is byte-for-byte as it was.
- **Every successful response carries `provenance`.** It is `"deterministic"`
  for all eleven tools, and it is the last field of the JSON body. A response
  from an optional module that used a model says `llm: <model>` instead, so a
  client can read how an answer was produced rather than infer it from the
  tool's name. Error results carry none.
- **`circle-ir-ai` is declared as an optional peer dependency** (`>=4.17.0`).
  Nothing changes at runtime: the server still looks for `circle-ir-ai/mcp` at
  startup and runs without it. The declaration lets npm warn when a
  `circle-ir-ai` too old to carry the module is installed next to the server.
- A `default` condition on the package's `exports`, so
  `require.resolve('@cognium/mcp-server')` finds the entry. The package is still
  ESM only.

### Changed
- **A request with malformed parameters is answered `-32602`, not `-32603`.**
  `tools/call` with a non-string `name`, with `arguments` that are not an
  object, or with no `params`, and `resources/read` with no `uri`, used to
  come back as an internal error carrying the validator's raw issue list. They
  now get the code JSON-RPC reserves for invalid parameters and one line that
  names the field: `Invalid params for tools/call: params.name: …`. A client
  that matched on `-32603` for these should match on `-32602`.

  Unchanged: an unknown method is `-32601`; a well-formed call to a tool with
  wrong arguments is a tool result with `isError: true`, not a protocol error.

#### Consumer Impact
- **A consumer that compares a whole response body with a stored one** — a
  snapshot test, a cache keyed on the response text — sees every successful
  response change, because of the added `provenance` field. Nothing is removed
  or renamed, so a consumer that reads fields by name is unaffected.

## [0.2.1] - 2026-10-02

Tested against `circle-ir` **4.9.29** (range `4.9`), MCP SDK **^1.30.1** and the
`circle-ir-ai/mcp` module **4.17.0**. No tool was added, removed or renamed and
no schema changed: `tools/list` is identical to 0.2.0.

### Changed
- **The package moved to its own repository,
  [cogniumhq/cognium-mcp](https://github.com/cogniumhq/cognium-mcp)**, with its
  history. The npm name, the bin name and everything the package exports are
  unchanged; only `repository`, `homepage` and `bugs` in the manifest point
  somewhere new. Issue numbers in earlier entries of this file refer to
  [cogniumhq/cognium-dev](https://github.com/cogniumhq/cognium-dev), where the
  package lived until 0.2.0.

### Added
- A test that sends one fixed set of requests over stdio and over streamable
  HTTP and compares the responses byte for byte, with an optional module loaded
  on both.

### Fixed
- The README told a reader running from a clone to start `dist/index.js`. Since
  0.2.0 that file is the side-effect-free library entry and starts nothing; the
  binary is `dist/bin.js`.

## [0.2.0] - 2026-10-01

Tested against `circle-ir` **4.9.29** (range `4.9`) and MCP SDK **^1.30.1**. No
tool was added, removed or renamed, and no response schema changed: `tools/list`
on a default install is the same eleven tools it was on 0.1.21.

### Added
- **The package is importable.** `dist/index.js` is now a side-effect-free
  library entry exporting `buildServer`, `createServer`, `ProjectCache` and the
  types below. A host can build a server and mount it over its own transport
  without spawning a subprocess.
- **Optional tool modules.** `buildServer({ modules })` takes an array of
  `ToolModule` — `{ id, version, licence, circleIrRange, register(server, ctx) }`
  — and registers each after the eleven built-in tools. A module receives
  `ctx = { cache, enablement }`: the server's own analysis cache, so a module
  need not parse a project twice, and what the install is allowed to offer.
- **`createServer()`** resolves the optional modules, computes enablement once
  per process, and returns both the server and what it found.
- **Three states, reported not enforced.** `floor` (this package alone),
  `extended` (an optional module loaded) and `commercial` (a licence token that
  verified). The state is computed once from the environment and the user config
  directory, and it decides what is *listed*; it locks no feature, and a module
  that is installed stays installed whatever the state.
- **Offline licence verification** (`verifyLicence`): Ed25519 over a compact
  signed token, with no network, no cache and nothing written. Verdicts are
  `valid`, `expired`, `invalid-signature`, `malformed`, `no-key` and `absent`.
  A wrong key and an altered payload are indistinguishable offline and both
  report `invalid-signature`, which the tests assert rather than paper over.
  No verification key is published yet, so tokens currently report `no-key`.
- **The token format.** `cognium-lic-v1.<base64url payload>.<base64url
  signature>`, payload `{ kid, org, tier, iat, expiry, entitlements? }`. The
  signature covers the payload's **canonical** form (RFC 8785), not the bytes
  it arrived in, so a token survives being re-encoded in transit. `kid` names
  the signing key and is itself signed, so keys rotate without invalidating
  tokens already issued — a verifier keeps the retired key while tokens signed
  by it are in date. The prefix is versioned, so a change to the shape is a
  prefix bump rather than a silent break. The signature covers every member of
  the payload, including ones this version does not read, so an issuer can add
  a field without breaking verifiers already installed. A date-only `expiry`
  is in date through the whole of that UTC day.
- **`canonicalise()`** — RFC 8785 JSON canonicalisation, forty lines and no new
  dependency, tested against the RFC's own key-ordering vector.
- **One startup line** on stderr naming the version, the `circle-ir` it is
  running against, the state, and any module loaded. Never the token, and never
  the endpoint's value.

### Changed
- **The bin moved from `dist/index.js` to `dist/bin.js`.** The bin *name*,
  `mcp-server-cognium-dev`, is unchanged, so `npx @cognium/mcp-server` and every
  existing client configuration keep working. This is the breaking part of the
  minor bump: anything that executed the file path directly must point at
  `dist/bin.js`. Importing the package no longer attaches a transport to the
  importing process's stdin and stdout.
- **Server name and version come from the manifest.** They were string literals
  and had drifted to `0.1.0` while the package was at `0.1.21`, so the
  `initialize` handshake under-reported the version. It now reports the real one.
- Coverage thresholds ratcheted to the newly measured values (94 statements,
  84 branches, 96 functions, 96 lines).

### Fixed
- A module that is absent, broken, wrongly shaped, built against another
  `circle-ir` minor, or throwing from `register` can no longer take the server
  down. Each case is refused on one stderr line and the eleven built-in tools
  serve as normal. A patch-level `circle-ir` difference is accepted on purpose:
  that is the release-time pin check's job, not the loader's.
- **#409: `.ts` files are parsed with the TypeScript grammar.** The server passed
  `circle-ir` an explicit grammar map that loaded the JavaScript grammar for
  `typescript`, overriding the library's own default. TypeScript-only syntax then
  parsed as error-recovered garbage: an interface method signature
  `query(text: string): Promise<T>;` became a `query(...)` call and was reported
  as `sql_injection` and `missing-await` on the signature line. `.js` files are
  unaffected, and `.tsx` already used its own grammar.

  This also removes an order dependence. Another library in the same process
  that initialised `circle-ir` first, with the TypeScript grammar, decided how
  every later tool parsed `.ts` — so the same call could answer differently
  depending on what had run before it.

#### Consumer Impact
- **Results for TypeScript files change, in both directions, with no error.**
  Applies to every tool that analyses a project: `scan`, `taint_paths`,
  `list_entry_points`, `attack_surface_summary`, `list_reachable_sinks`,
  `explain_finding`, `find_similar`. On 20,988 `.ts` files from public
  repositories, comparing the two grammars: **550 taint flows removed and 502
  added**; sinks 1,433 removed and 1,953 added. Sampled removals were misparses
  of casts, generics and type annotations read as calls. They were not all
  labelled, so a removed flow is not guaranteed to have been a false positive.
- **Many more note-level findings on TypeScript**: 38,437 added against 2,432
  removed on that corpus, mostly `missing-public-doc`, `variable-shadowing` and
  `leaked-global`. The JavaScript grammar dropped whole functions and classes
  that used TypeScript-only syntax, so those passes never saw them.
- A consumer holding a baseline of TypeScript findings should regenerate it.
  JavaScript, and every other language, is unchanged.

## [0.1.21] - 2026-09-30

### Changed
- Adopts `circle-ir@4.9.29`, a C# recall release. C# scans report substantially
  more, and report **cross-file** C# taint flows for the first time — 4.9.28
  produced none. Juliet C# baseline detection goes 97 → **105 of 123** (85.4%)
  on the default taint config, CWE-81 goes 0/9 → **8/9**, and cross-file paths on
  the Juliet `_5xx`/`_7xx` sets go from 0 to 505 (272 true positives), with
  nothing lost. Driven by #539 (a `#if` directive hid every class member), #502
  (I/O, network and database reads as sources), #542 (response sinks follow the
  declared type, not the receiver name) and #530 + #503 part 2 (taint crosses a
  `StringBuilder`, and CodeDOM/Roslyn compilation are code-injection sinks —
  CWE-94 goes 0/10 to **10/10**, taking the 10 scored families to **115/123**,
  93.5%). No scored C# family is at zero any more. No MCP tool, schema or
  response-shape changes.

## [0.1.20] - 2026-09-30

### Changed
- Adopts `circle-ir@4.9.28`, a C# precision and recall pass. C# scans report
  about **30% fewer** security findings (506 → 355 flows over ten NIST Juliet C#
  taint families, 1,500 files); all 225 removals are `external_taint_escape`
  (CWE-668) noise and **no classical flow type is lost**. The release also adds
  **74 classical detections** in that sample (48 `xpath_injection`, 8
  `ldap_injection`, 8 `command_injection`, 6 `xss`, 3 `format_string`, 1 `crlf`)
  plus three new C# sink shapes (`Response.StatusDescription`, `(MarkupString)x`,
  tainted `HttpClient.BaseAddress`). TypeScript scans lose 130 false
  `variable-shadowing` findings. No MCP tool, schema or response-shape changes.

## [0.1.19] - 2026-09-29

### Changed
- Adopts `circle-ir@4.9.27`: C# request sources by declared type (#501),
  sources in a single-line `try` (#504), the ASP.NET Core `Response.WriteAsync`
  xss sink (#503), and findings no longer paired with a variable unrelated to
  the source (#508). `@modelcontextprotocol/sdk` moves to 1.30.1, and
  `fast-uri` / `ip-address` are overridden to patched versions (#506). No MCP
  tool, schema or response-shape changes.

## [0.1.18] - 2026-09-24

### Changed
- Adopts `circle-ir@4.9.26`: Go cross-function false positives removed (#472),
  Go bufio request-body source (#343), C# expression-statement sources (#339),
  parser init retry (#473). No MCP tool, schema or response-shape changes.

## [0.1.17] - 2026-09-23

### Changed
- Adopts `circle-ir@4.9.25` (lockstep; no library changes). No MCP tool,
  schema, or response-shape changes.

## [0.1.16] - 2026-09-22

### Changed
- Adopts `circle-ir@4.9.24`. No MCP tool, schema, or response-shape changes.

### Consumer Impact

Inherits two `circle-ir@4.9.24` robustness fixes to project analysis: a Python
starred-parameter (`*args`/`**kwargs`) function no longer crashes a cross-file
scan, and minified / bundled files (vendored `*.min.js` etc.) no longer hang or crawl a directory scan. No change on
ordinary source.

## [0.1.15] - 2026-09-22

### Changed
- Adopts `circle-ir@4.9.23`. No MCP tool, schema, or response-shape changes.

### Consumer Impact

Inherits the Go batch in `circle-ir@4.9.23`: an agent scanning Go code sees
far fewer low-confidence CWE-668 `external_taint_escape` findings (≈43%
removed) and more real findings on request bodies, gRPC request messages, and
`fmt.Fprintf` to a response writer. A stored Go baseline keyed on finding
counts should be re-taken. Non-Go results are unchanged.

## [0.1.14] - 2026-09-21

### Changed
- Adopts `circle-ir@4.9.22`. No MCP tool, schema, or response-shape changes.

### Consumer Impact

Inherits two `xml-entity-expansion` changes from `circle-ir@4.9.22`. Java and
Python `lxml` findings now carry **CWE-611 instead of CWE-776** (label only —
same rule id, same findings), so an agent or stored baseline matching this rule
by CWE should match `CWE-611`. And a hardened XML factory no longer hides an
unhardened one in the same Java file, which adds a small number of findings
(5 files across 102 real repositories, none removed).

## [0.1.13] - 2026-09-20

### Changed
- Adopts `circle-ir@4.9.21`. No MCP tool, schema, or response-shape changes.
- Runtime dependency `zod` `^3.23.8` -> `^4.6.5` (major). Tool input schemas are
  declared the same way and validate the same inputs; the four analysis tool
  handlers, filters and cache paths are now covered by tests that pass on it.
- Runtime dependency `yaml` `^2.8.3` -> `^2.9.1`. Floor bump only; the previous
  range already admitted 2.9.1.

### Consumer Impact

**None expected.** `circle-ir@4.9.21` adds an optional
`verification.flow_backed` field to the library's `generateFindings` output,
which this server does not use, so tool results are identical to 0.1.12. The one
thing to watch is the `zod` major: an install that dedupes `zod` with another
package pinned to v3 will now carry two copies.

## [0.1.12] - 2026-09-19

### Changed
- Adopts `circle-ir@4.9.20`. No MCP tool, schema, or response-shape changes.

### Consumer Impact

Inherits the Java false-positive removal in `circle-ir@4.9.20`: `File`/`Path`
path projections are no longer taint sources, so agents rescanning a
previously-scanned Java project will see fewer `path_traversal` findings. This
is FP removal with detection on genuinely tainted paths unchanged, not lost
coverage. A stored baseline keyed on finding counts should be re-taken.

## [0.1.11] - 2026-09-19

### Changed
- Adopts `circle-ir@4.9.19`. No MCP tool, schema, or response-shape changes.

### Consumer Impact

Inherits the Java false-positive removal in `circle-ir@4.9.19`: `System.out` /
`System.err` prints are no longer reported as XSS (#387). Agents rescanning a
previously-scanned Java project will see fewer findings — this is FP removal with zero
measured true-positive loss, not lost detection. A stored baseline keyed on finding
counts should be re-taken.

## [0.1.10] - 2026-09-19

### Changed
- Adopts `circle-ir@4.9.17`. No MCP tool, schema, or response-shape changes.

### Consumer Impact

Inherits the additive detection changes in `circle-ir@4.9.17`: new `path_traversal` (CWE-22)
findings on Go code (#374) and new `xss` flows on Python return-value sinks (#368). Agents
rescanning a previously-scanned Go or Python project will see new findings that are not a
regression.

## [0.1.9] - 2026-09-18

### Changed
- Adopts `circle-ir@4.9.16`. No MCP tool, schema, or response-shape changes.

### Consumer Impact

Inherits the new `trust_boundary` (CWE-501) findings from `circle-ir@4.9.16` on Python code
writing untrusted data into a Flask session (#363). Purely additive — 17 findings added on
OWASP BenchmarkPython, all on genuinely vulnerable files, none removed.

## [0.1.8] - 2026-09-18

### Changed
- Adopts `circle-ir@4.9.15`. No MCP tool, schema, or response-shape changes.

### Consumer Impact

Inherits the finding-count changes in `circle-ir@4.9.15`, which move in **both** directions:
fewer `code_injection` / `xss` / `sql_injection` from three JS/TS sink-shape
misclassifications (#358), and **new** C# CWE-502 findings where a `using` declaration now
binds a taint source (#359). A rescan against an existing baseline will show movement that
is not a regression; see the `circle-ir` changelog for the measured numbers.

## [0.1.7] - 2026-09-14

### Changed
- Adopts `circle-ir@4.9.14`. No MCP tool, schema, or response-shape changes.

### Consumer Impact

Inherits the finding-count changes in `circle-ir@4.9.14`, which move in **both**
directions — new CWE-78 on `ProcessBuilder` shell wrappers (#351), a CWE-668 becoming a
CWE-89 on try-with-resources JDBC (#350), and fewer `xss` / `log_injection` findings where
a source variable's name merely appeared inside a string literal at the sink (#353), plus
fewer `plugin_param` sources from never-written map keys (#346). A rescan against an
existing baseline will show movement that is not a regression; see the `circle-ir`
changelog for the measured numbers.

## [0.1.6] - 2026-09-11

### Changed
- Adopts `circle-ir@4.9.13`. No MCP tool, schema, or response-shape changes.

### Consumer Impact
- **Finding counts move in both directions.** Tool responses gain `blocking-main-thread` rows for inline Express/Koa route handlers and `path_traversal` rows where a containment guard falls through without rejecting; they lose C# `path_traversal` (canonicalize-then-contain), C# `ssrf` (constant `BaseAddress` with a relative path), Java/Python `log_injection` (CRLF strip in a helper) and C# `ldap_injection` / `xpath_injection` / `command_injection` / `sql_injection` where an allowlist character strip is applied (circle-ir #272, which merged after the release tag was cut but is present in the published `circle-ir@4.9.13`). Severity tiers are unchanged this release.

## [0.1.5] - 2026-09-10

### Changed
- Adopts `circle-ir@4.9.12`. No MCP tool, schema, or response-shape changes.

### Consumer Impact
- **Severities move upward.** circle-ir #281 threads finding confidence into the severity rules; the `xss`, `path_traversal`, `xxe`, `ssrf`, `ldap_injection` and `xpath_injection` families could not previously be rated above `medium`. Tool responses will carry more `high` severities for identical code. Nothing is added, removed, or lowered.

## [0.1.4] - 2026-09-10

### Changed
- Adopts `circle-ir@4.9.11`, which carries five taint-precision fixes: C# object-carried SQL no longer reports one vulnerability three times, derived taint aliases no longer leak across methods, C# sibling parameters on a signature line are no longer co-tainted, `RegExp.prototype.exec` no longer matches the command-injection sink, and Python `re.compile` no longer matches the code-injection sink. No MCP tool, schema, or response-shape changes.

## [0.1.3] - 2026-09-02

### Changed

- Bump the `circle-ir` dependency to `4.9.10`, which drops the Rust `format!`
  format_string false positive (#294 part 1) and fixes the http_param/http_query
  → xxe finding-reach-map false negative (#282).

## [0.1.2] - 2026-08-31

### Added

- Record the MIT `LICENSE` in the repository package directory and bump the
  version to match the published `latest` tag. Every published tarball
  (`0.1.0`, `0.1.1`, `0.1.2`) already includes the license text; `0.1.1` was
  an intermediate republish left over from an interrupted publish, and `0.1.2`
  is the current `latest`.

## [0.1.0] - 2026-07-15

### Added

- Initial MVP of the Model Context Protocol server for circle-ir.
- Stdio transport (default) for Claude Desktop / Claude Code / Cursor.
- `ProjectCache` with mtime-based invalidation and LRU eviction (cap 3
  concurrent project analyses).
- 11 tools exposing SAST capabilities to LLM clients:
  - `scan` — run full circle-ir analysis on a file or directory.
  - `explain_finding` — CWE metadata + remediation guidance for a single
    finding.
  - `taint_paths` — list cross-file taint flows with optional filters.
  - `list_entry_points` — enumerate Tier-1 attacker-reachable methods.
  - `check_sanitizer` — verify a function is a known sanitizer for a
    sink type.
  - `describe_sink` — metadata about a sink category (CWE, severity,
    remediation).
  - `describe_source` — metadata about a taint source category.
  - `attack_surface_summary` — one-shot codebase attack-surface report.
  - `list_reachable_sinks` — BFS from an entry point to reachable sinks.
  - `find_similar` — cluster findings by shape for bulk triage.
  - `refresh` — invalidate the cache for specific files or the entire
    project.
- 5 read-only resources:
  - `cognium://sast-finding-schema`
  - `cognium://sink-catalog`
  - `cognium://source-catalog`
  - `cognium://sanitizer-catalog`
  - `cognium://passes`
- Size-bounded serialization (findings capped at 500 per response,
  string fields truncated at 2 KB, IR graphs omitted).
- No changes to circle-ir engine — MCP is a strictly additive wrapper.
