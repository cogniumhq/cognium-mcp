#!/usr/bin/env node
/**
 * Plugin pin check: every MCP config a plugin ships launches one exact
 * `@cognium/mcp-server` release.
 *
 * Without a version, `npx -y @cognium/mcp-server` runs whatever `latest` is
 * on every editor start, so one bad publish reaches every plugin user on
 * their next launch, with no review in between. With a pin, a new server
 * reaches plugin users only through a pull request that moves the pin, made
 * after the release it names is on npm.
 *
 * The Smithery listing (`smithery.yaml` at the repository root) launches the
 * server too, so it is held to the same pin.
 *
 * Fails when:
 *
 *   1. a config launches `@cognium/mcp-server` without an exact version;
 *   2. two configs pin different versions;
 *   3. the pinned version has no entry in packages/mcp-server/CHANGELOG.md,
 *      or is newer than packages/mcp-server/package.json, so it cannot be a
 *      release of this tree.
 *
 * Usage: node scripts/check-plugin-pin.mjs [repo-root]
 * Exits 1 and prints one line per problem.
 */

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const SERVER = '@cognium/mcp-server';
const EXACT = /^\d+\.\d+\.\d+$/;
const CONFIG_FILES = ['.mcp.json', 'mcp.json'];

const parts = (version) => version.split('.').map(Number);
const newer = (a, b) => {
  const [x, y] = [parts(a), parts(b)];
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return x[i] > y[i];
  return false;
};

/** Every plugin MCP config, as paths relative to `root`. */
export function pluginConfigs(root) {
  const plugins = join(root, 'plugins');
  if (!existsSync(plugins)) return [];
  return readdirSync(plugins, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .flatMap((d) => CONFIG_FILES.map((f) => `plugins/${d.name}/${f}`))
    .filter((rel) => existsSync(join(root, rel)))
    .sort();
}

/** Returns the problems found under `root`; an empty array means the pin holds. */
export function checkPluginPin(root) {
  const problems = [];
  const pins = new Map();

  for (const rel of pluginConfigs(root)) {
    const config = JSON.parse(readFileSync(join(root, rel), 'utf8'));
    for (const [name, server] of Object.entries(config.mcpServers ?? {})) {
      for (const arg of server.args ?? []) {
        if (arg !== SERVER && !arg.startsWith(`${SERVER}@`)) continue;
        const version = arg.slice(SERVER.length + 1);
        if (!EXACT.test(version)) {
          problems.push(`${rel} (${name}) launches "${arg}"; pin an exact release, e.g. ${SERVER}@1.2.3`);
        } else {
          pins.set(rel, version);
        }
      }
    }
  }

  const smithery = join(root, 'smithery.yaml');
  if (existsSync(smithery)) {
    const text = readFileSync(smithery, 'utf8');
    const launches = [...text.matchAll(/['"](@cognium\/mcp-server(?:@[^'"]*)?)['"]/g)].map((m) => m[1]);
    for (const arg of launches) {
      const version = arg.slice(SERVER.length + 1);
      if (!EXACT.test(version)) {
        problems.push(`smithery.yaml launches "${arg}"; pin an exact release, e.g. ${SERVER}@1.2.3`);
      } else {
        pins.set('smithery.yaml', version);
      }
    }
  }

  const versions = [...new Set(pins.values())];
  if (versions.length > 1) {
    problems.push(`plugin configs pin different versions: ${[...pins].map(([rel, v]) => `${rel}@${v}`).join(', ')}`);
  }

  const pkgDir = join(root, 'packages', 'mcp-server');
  const current = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8')).version;
  const changelog = readFileSync(join(pkgDir, 'CHANGELOG.md'), 'utf8');
  for (const version of versions) {
    if (newer(version, current)) {
      problems.push(`plugins pin ${SERVER}@${version}, newer than packages/mcp-server (${current})`);
    }
    if (!changelog.includes(`## [${version}]`)) {
      problems.push(`plugins pin ${SERVER}@${version}, which has no entry in packages/mcp-server/CHANGELOG.md`);
    }
  }

  return problems;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = resolve(process.argv[2] ?? '.');
  const problems = checkPluginPin(root);
  if (problems.length > 0) {
    for (const problem of problems) console.error(`plugin pin: ${problem}`);
    process.exit(1);
  }
  console.log('plugin pin: OK');
}
