# cognium-mcp

The `cognium` command line, the MCP server and the editor plugins for the open-source checking engine behind [Cognium Autonomous Loop](https://cognium.net). Use the engine from your terminal, your CI, or your coding agent: Claude Code, Cursor, Claude Desktop or any other MCP client.

```bash
npm install -g cognium
cognium scan ./src
```

Cognium Autonomous Loop is in early access: [join the waitlist at cognium.net](https://cognium.net/#waitlist). The open-source checking engine runs today.

**Contents**

- [The server](#the-server)
- [What this repository promises](#what-this-repository-promises)
- [Development](#development)
- [Where the engine lives](#where-the-engine-lives)
- [License](#license)
- [Getting help](#getting-help)

| | What | Where |
|---|---|---|
| [`cognium`](./packages/cli) | The one CLI: `scan`, `metrics`, `sbom`, `deps`, graph facts, `recheck`, and `cognium mcp`. Replaces `cognium-dev` and the `cognium-ai` command line ([migrating](./packages/cli/README.md#migrating-from-cognium-dev-and-cognium-ai)) | [![npm](https://img.shields.io/npm/v/cognium.svg)](https://www.npmjs.com/package/cognium) |
| [`@cognium/mcp-server`](./packages/mcp-server) | MCP server for Cursor, Claude Desktop, Claude Code and any other MCP client | [![npm](https://img.shields.io/npm/v/@cognium/mcp-server.svg)](https://www.npmjs.com/package/@cognium/mcp-server) |
| [cognium-dev plugin](./plugins/cognium-dev) | Skills, rules, commands and an agent, wired to the server | Cursor and Claude Code marketplaces, from this repository |

## The server

`cognium mcp` starts the same server.

```bash
npx -y @cognium/mcp-server
```

It speaks MCP over stdio and serves eighteen deterministic static-analysis tools
built on [`circle-ir`](https://www.npmjs.com/package/circle-ir): scan a project,
list entry points and reachable sinks, trace taint paths, explain a finding,
check a sanitizer. No API key, no network, no model.

The same package is also a library, so a host can mount the server over its own
transport:

```ts
import { createServer } from '@cognium/mcp-server';

const { server } = await createServer();
await server.connect(transport);
```

Optional tool modules are loaded when they are installed next to the server.
[`circle-ir-ai`](https://www.npmjs.com/package/circle-ir-ai) ships one,
`circle-ir-ai/mcp`, which adds ten more tools. A module built against a
different `circle-ir` minor is refused, on stderr and to the client (the
server's capabilities and `instructions`), and the eighteen
built-in tools keep serving.

Client configuration, the environment variables and the licence states are in
the [package README](./packages/mcp-server/README.md).

## What this repository promises

The tool list and its schemas are the API. A removed or renamed tool, or a
changed schema, is a major version; a new tool or field is a minor. A first
`outputSchema` on a tool that had none counts as a new field; once declared,
removing or changing it is a major. CI holds that, and the other promises, as
separate checks:

| Check | Holds |
|---|---|
| one answer | the same requests get byte-identical responses over stdio and over streamable HTTP |
| three states | the expected tool list and startup lines with and without a module, an endpoint and a licence token |
| module refusal | a module on another `circle-ir` minor is refused and the built-in tools serve |
| protocol | the handshake, valid JSON Schema for every tool, and no side effects on import |
| manifest | what the tarball contains, and that it carries only the MIT licence |
| install | a packed build installs into an empty directory and serves the same tools as its base (a pull request) or the last release (a release) |
| pin check | `circle-ir` is pinned exactly, resolved once, and named in the changelog |
| self-scan | a published release of the scanner finds nothing high or critical in the server's own source, beyond a short, checked list of known false positives |

## Development

```bash
npm install
npm run build
npm test
npm run lint
npm run check:pins
```

Run the tests with `npm test`, which runs the `mcp-server` and `cli` workspace suites.

- `npm test -w packages/cli` runs only the CLI's tests.
- `npm test -w packages/mcp-server` runs only the server's tests.

Both need `npm run build` first.

Node.js 20.19 or newer. See [CONTRIBUTING.md](./CONTRIBUTING.md) and
[RELEASING.md](./RELEASING.md).

## Where the engine lives

The analysis itself is [`circle-ir`](https://github.com/cogniumhq/cognium-dev),
in the cognium-dev repository. The server lived there until 0.2.0 and moved here
with its history; issue numbers in older commits and changelog entries refer to
that repository. The `cognium` CLI was ported here from cognium-dev's
`packages/cli` at 4.24.0; `cognium-dev` forwards to it from its last release.

## License

MIT. See [LICENSE](./LICENSE).

## Getting help

For questions and bug reports, open an issue in this repository's
[GitHub issues](https://github.com/cogniumhq/cognium-mcp/issues).
