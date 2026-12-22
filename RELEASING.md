# Releasing `@cognium/mcp-server`

A release is a tag. Pushing `mcp-server-v<version>` starts the
[Release workflow](.github/workflows/release.yml), which publishes to npm with
provenance once a maintainer approves it. Nobody publishes from a laptop:
`publishConfig.provenance` makes that fail, and the package's npm settings
disallow token publishes once its trusted publisher is configured.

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
build against the release on npm. A removed or renamed tool, or a changed
schema, passes only when the version being released is a new major.

## Publish

Merge the version bump to `main`, then tag that commit:

```bash
git tag mcp-server-v<version> <commit>
git push origin mcp-server-v<version>
```

The workflow's `verify` job checks the tag against `package.json`, runs
`npm run release:check` and packs the tarball. Its `publish` job waits for
approval of the `release` environment, then publishes that tarball through npm
trusted publishing. A tag whose version differs from `package.json`, or a
version already on npm, fails before anything is built.

## After

Check the published package the way a user gets it:

```bash
node scripts/verify-install.mjs @cognium/mcp-server@<version> --same-tools-as @cognium/mcp-server@<previous>
```

The registry can take a minute to show a new version; a 404 right after
publishing is not a failed publish.

Then move the plugin to the new release in a pull request: set
`@cognium/mcp-server@<version>` in `plugins/cognium-dev/.mcp.json` and
`plugins/cognium-dev/mcp.json`, bump the plugin version in both
`plugin.json` files and `.cursor-plugin/marketplace.json`, and add a plugin
changelog entry. `npm run check:plugin-pin` fails if the two configs disagree
or name a version this tree has not released. Plugin users stay on the
previous release until that pull request merges.

## Anthropic's plugin directory

The plugin is also listed in Anthropic's plugin directory, separately from
the `cognium` marketplace in this repository. A directory listing does not
follow `main`: after a plugin version merges, it reaches directory users
only when it is submitted again.

1. Check the plugin the way the directory does (Claude Code v2.1.305 or
   later):

   ```bash
   claude plugin validate ./plugins/cognium-dev --profile directory --strict
   ```

   The directory also runs a safety scan and a policy review that this
   command does not. A new host that the plugin, its hooks or its MCP
   server reach goes under `network.hosts` in
   `plugins/cognium-dev/.claude-plugin/plugin.json`.
2. Submit from the developer portal at claude.ai/directory/manage. That
   needs a paid claude.ai plan and, on Team or Enterprise, a role that can
   submit, such as Owner. Pull requests to `anthropics/claude-plugins-official`
   are not a submission route.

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
