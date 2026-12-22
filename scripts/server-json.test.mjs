// The MCP Registry listing (packages/mcp-server/server.json) must match the
// package it lists. The registry checks `mcpName` inside the published
// tarball against `name` here, so a mismatch fails only at publish time,
// after npm already has the release. These checks catch it on the PR.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = dirname(dirname(fileURLToPath(import.meta.url)));
const read = (p) => JSON.parse(readFileSync(join(REPO, p), 'utf8'));
const server = read('packages/mcp-server/server.json');
const pkg = read('packages/mcp-server/package.json');

test('server.json name equals mcpName in package.json', () => {
  assert.equal(server.name, pkg.mcpName);
});

test('server.json lists this npm package at its current version', () => {
  assert.equal(server.packages.length, 1);
  const [p] = server.packages;
  assert.equal(p.registryType, 'npm');
  assert.equal(p.identifier, pkg.name);
  assert.equal(p.transport.type, 'stdio');
  // The release workflow's registry job rewrites both to the tag's version;
  // keeping them equal here keeps a local `mcp-publisher validate` honest.
  assert.equal(server.version, pkg.version);
  assert.equal(p.version, pkg.version);
});

test('server.json stays inside the registry limits', () => {
  assert.ok(server.description.length >= 1 && server.description.length <= 100, `description is ${server.description.length} characters; the registry allows 1–100`);
  assert.ok(server.title.length <= 100);
  for (const icon of server.icons ?? []) {
    assert.match(icon.src, /^https:\/\//, 'icon src must be an HTTPS URL');
    assert.ok(icon.src.length <= 255);
  }
});

test('server.json declares the allowed-roots variable the server reads', () => {
  const names = (server.packages[0].environmentVariables ?? []).map((v) => v.name);
  assert.ok(names.includes('COGNIUM_MCP_ALLOWED_ROOTS'));
  const src = readFileSync(join(REPO, 'packages/mcp-server/src/roots.ts'), 'utf8');
  assert.match(src, /COGNIUM_MCP_ALLOWED_ROOTS/);
});
