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

# ---- server: the runtime image ----
FROM ${NODE_IMAGE} AS server
ARG VERSION=unknown
ARG REVISION=unknown
LABEL org.opencontainers.image.title="cognium-mcp-server" \
      org.opencontainers.image.description="@cognium/mcp-server over stdio: deterministic static-analysis tools for MCP clients" \
      org.opencontainers.image.source="https://github.com/cogniumhq/cognium-mcp" \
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
# The node image's own unprivileged user (uid 1000). The server writes nothing
# outside the paths a client gives it, so the root filesystem can be read-only.
USER node
ENTRYPOINT ["node", "/app/packages/mcp-server/dist/bin.js"]
