Fixture projects for the client-level end-to-end suite (`tests/e2e/`).

Each is small, synthetic and written for this repository: no third-party
code, and every package, group and advisory id below is fictional.

- `typescript/` — an HTTP handler that builds SQL from a query parameter (one
  taint finding), an escaping helper, an exported API and a helper nothing
  calls. Its `package.json` and `package-lock.json` pin a fictional npm
  package that the advisory snapshot under `.cognium/advisory/osv-npm/`
  marks as affected.
- `typescript-base/` — the same project one change earlier, for the tools that
  compare two trees (`removal_reach`, `diff_stable_ids`). It has one exported
  function that the head no longer has.
- `java/` — a Maven project: a class hierarchy for `find_callers` and
  `find_callees`, a handler that runs a request header as a command, and a
  class that calls a fictional library (`org.example.e2e:parsekit`), which
  `dependency_calls` reads from a jar the test writes. `pom.xml` and
  `dependency-tree.txt` pin that library at a version the snapshot under
  `.cognium/advisory/osv-maven/` marks as affected.
- `python/` — a module with an entry point, a reached helper and a helper
  nothing calls.
- `go/` — the same shape in Go, with its `go.mod`.
