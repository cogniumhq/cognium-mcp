# Releasing `@cognium/mcp-server`

Publishing is done by hand, by a maintainer with npm access. Nothing in CI
publishes.

## Before

1. **Version** in `packages/mcp-server/package.json`, following the rule in the
   README: a removed or renamed tool or a changed schema is a major, a new tool
   or field is a minor, anything else a patch.
2. **Changelog entry** for that version, stating the `circle-ir` version it was
   tested against and, if one was used, the optional module version.
   `npm run check:pins` fails without it.
3. **`circle-ir` pin.** It is exact and moves only on purpose. Optional modules
   are refused at load when they were built against another minor, so a minor
   bump here has to be matched by a module release on the same minor.
4. **CI green on `main`**, including the `install` check, which compares the
   packed build's `tools/list` with the release on npm.

`npm run release:check` runs all of it locally: lint, the script tests, build,
typecheck, the suite with coverage thresholds, the pin check, and the packed
build against the release on npm. `npm publish` runs it too, through
`prepublishOnly`, and stops if any part fails. A removed or renamed tool, or a
changed schema, passes only when the version being released is a new major.

## Publish

```bash
npm ci
npm run build
cd packages/mcp-server
npm publish
```

`prepublishOnly` runs `release:check`, so a publish that would break a promise
in the README does not go out. Use `npm publish --dry-run` to see the result
without publishing.

## After

```bash
git tag mcp-server-v<version> <commit>
git push origin mcp-server-v<version>
```

Then check the published package the way a user gets it:

```bash
node scripts/verify-install.mjs @cognium/mcp-server@<version> --same-tools-as @cognium/mcp-server@<previous>
```

The registry can take a minute to show a new version; a 404 right after
publishing is not a failed publish.

# Releasing `cognium` (the one CLI, `packages/cli`)

`cognium` is published from this repository by GitHub Actions with npm
trusted publishing and provenance : `npm i -g cognium`
then shows "Built and signed on GitHub Actions" and a `gitHead` equal to the
release tag. Nothing is published from a laptop.

## Once, before the first 5.x release (an npm owner of `cognium`)

1. On npmjs.com, package `cognium` → Settings → **Trusted publisher**:
   GitHub Actions, repository `cogniumhq/cognium-mcp`, workflow
   `release-cognium.yml`, environment `npm`.
2. In this repository, create the environment `npm` (Settings → Environments)
   with the maintainers as required reviewers.
3. Deprecate the 1.x line (already approved, ):
   `npm deprecate "cognium@<5" "Superseded. Use cognium-dev until cognium 5 is released, then npm i -g cognium."`

## Each release

1. **Order.** `cognium` depends on the exact `@cognium/mcp-server` it ships
   with and the same exact `circle-ir`. Publish the server first (above), then
   `cognium`. `npm run check:pins` fails if the two disagree.
2. **Version and changelog** in `packages/cli` (`package.json`,
   `src/version.ts`, `CHANGELOG.md` naming the `circle-ir` it was tested
   against).
3. **Readiness.** OWASP BenchmarkJava with the cognium-dev bench script
   against the previous release: `tp_loss=0`.
   ```bash
   # in a cognium-dev checkout, with BenchmarkJava at 20cbf3d
   cognium scan BenchmarkJava --format json --category security -l java -q > new.json
   npx cognium-dev@4.24.0 scan BenchmarkJava --format json --category security -l java -q > old.json
   node bench/sast/score-owasp.mjs expectedresults-1.2.csv new.json   # TPR/FPR not below old.json
   ```
4. **Tag** `cognium-v<version>` (candidates `cognium-v<version>-rc.N`) on the
   release commit and push it. The workflow checks that the tag equals the
   package version, runs the build, the tests and the pin check, and publishes
   with `--provenance` after the `npm` environment's approval. An `-rc.N` tag
   publishes under the `next` dist-tag.

## After

```bash
npm view cognium@<version> dist.attestations   # provenance present
npm i -g cognium@<version> && cognium version  # prints the pinned circle-ir and server
```

Then the forwarding releases of `cognium-dev` and `cognium-ai` and their
deprecations follow in their own repositories.
