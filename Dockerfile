# syntax=docker/dockerfile:1
#
# The image of @cognium/mcp-server, built from this repository at a commit
# (the lockfile's dependencies, not the npm tarball), so the image is the code
# that was reviewed.
#
#   docker build -t cognium-mcp-server .
#   docker run --rm -i -v "$PWD:/work:ro" -e COGNIUM_MCP_ALLOWED_ROOTS=/work cognium-mcp-server
#
# Target `server` (the default, last stage): the server over stdio, as
# `npx @cognium/mcp-server` runs it. Tools read only under
# COGNIUM_MCP_ALLOWED_ROOTS (or the client's MCP roots); the image sets none,
# so a client that sends no roots is refused every path until you set it.
#
# Target `call`: image/mcp-call.mjs, one batch of tool calls from a request
# file and a source archive to one output.json, for hosts that run a
# container per call (`docker build --target call -t cognium-mcp-call .`).
#
# The base is pinned by digest (the multi-arch index of node:22-bookworm-slim,
# resolved 2026-12-24). Change it only to another digest, in its own PR;
# scripts/check-dockerfile.mjs refuses a FROM or a base that is not pinned.

ARG NODE_IMAGE=node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e

# ---- build: compile the server (dev dependencies stay in this stage) ----
FROM ${NODE_IMAGE} AS build
WORKDIR /src
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/mcp-server/package.json packages/mcp-server/
COPY packages/cli/package.json packages/cli/
RUN npm ci --workspace packages/mcp-server --ignore-scripts --no-audit --no-fund
COPY packages/mcp-server/tsconfig.json packages/mcp-server/
COPY packages/mcp-server/src packages/mcp-server/src
RUN npm run build -w packages/mcp-server

# ---- deps: the server's production dependencies only ----
FROM ${NODE_IMAGE} AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/mcp-server/package.json packages/mcp-server/
COPY packages/cli/package.json packages/cli/
RUN npm ci --omit=dev --workspace packages/mcp-server --ignore-scripts --no-audit --no-fund \
 && mkdir -p packages/mcp-server/node_modules

# ---- runtime: what both targets share ----
FROM ${NODE_IMAGE} AS runtime
ARG VERSION=unknown
ARG REVISION=unknown
LABEL org.opencontainers.image.source="https://github.com/cogniumhq/cognium-mcp" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.version="${VERSION}" \
      org.opencontainers.image.revision="${REVISION}"
ENV NODE_ENV=production
WORKDIR /app
COPY --from=deps /app/node_modules /app/node_modules
COPY --from=deps /app/packages/mcp-server/node_modules /app/packages/mcp-server/node_modules
COPY --from=build /src/packages/mcp-server/package.json /app/packages/mcp-server/package.json
COPY --from=build /src/packages/mcp-server/dist /app/packages/mcp-server/dist
COPY LICENSE /app/LICENSE

# ---- call: one batch of tool calls from files to one result file ----
# image/mcp-call.mjs reads a request (`mcp-call/1`) and a source tree (a tar
# archive), runs the calls in one server session and writes output.json. It
# needs no network and writes only under TMPDIR (/tmp) and its output dir.
FROM runtime AS call
LABEL org.opencontainers.image.title="cognium-mcp-call" \
      org.opencontainers.image.description="@cognium/mcp-server tool calls from a request file and a source archive to one result file"
COPY image/mcp-call.mjs /app/image/mcp-call.mjs
# Where a host that runs a container per call puts the inputs (each at
# /inputs/<i>, with an index) and collects the result; flags override both.
ENV MCP_CALL_INPUTS=/inputs/index.json \
    MCP_CALL_OUT=/out
USER node
ENTRYPOINT ["node", "/app/image/mcp-call.mjs"]

# ---- server (default): the server over stdio ----
FROM runtime AS server
LABEL org.opencontainers.image.title="cognium-mcp-server" \
      org.opencontainers.image.description="@cognium/mcp-server over stdio: deterministic static-analysis tools for MCP clients"
# The node image's own unprivileged user (uid 1000). The server writes nothing
# outside the paths a client gives it, so the root filesystem can be read-only.
USER node
ENTRYPOINT ["node", "/app/packages/mcp-server/dist/bin.js"]
