import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkPluginPin, pluginConfigs } from './check-plugin-pin.mjs';

const REPO = dirname(dirname(fileURLToPath(import.meta.url)));

const cleanup = [];
test.after(() => { for (const d of cleanup) rmSync(d, { recursive: true, force: true }); });

const config = (arg) => JSON.stringify({ mcpServers: { cognium: { command: 'npx', args: ['-y', arg] } } });

/** A throwaway repo with one plugin, its two configs, and the server's manifest and changelog. */
function repo({ claude = '@cognium/mcp-server@0.8.1', cursor = claude, version = '0.9.0', released = ['0.9.0', '0.8.1'] } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'plugin-pin-'));
  cleanup.push(root);
  mkdirSync(join(root, 'plugins', 'cognium-dev'), { recursive: true });
  writeFileSync(join(root, 'plugins', 'cognium-dev', '.mcp.json'), config(claude));
  writeFileSync(join(root, 'plugins', 'cognium-dev', 'mcp.json'), config(cursor));
  mkdirSync(join(root, 'packages', 'mcp-server'), { recursive: true });
  writeFileSync(join(root, 'packages', 'mcp-server', 'package.json'), JSON.stringify({ name: '@cognium/mcp-server', version }));
  writeFileSync(
    join(root, 'packages', 'mcp-server', 'CHANGELOG.md'),
    `# Changelog\n\n## [Unreleased]\n\n${released.map((v) => `## [${v}] - 2026-11-01\n\nText.\n`).join('\n')}`,
  );
  return root;
}

test('passes when both configs pin the same released version', () => {
  assert.deepEqual(checkPluginPin(repo()), []);
});

test('a pin that lags an unreleased version bump is fine', () => {
  assert.deepEqual(checkPluginPin(repo({ version: '0.9.0', released: ['0.8.1'] })), []);
});

test('rejects an unversioned launch', () => {
  assert.match(checkPluginPin(repo({ claude: '@cognium/mcp-server' })).join('\n'), /\.mcp\.json \(cognium\) launches "@cognium\/mcp-server"/);
});

test('rejects a range or dist-tag', () => {
  assert.match(checkPluginPin(repo({ claude: '@cognium/mcp-server@^0.8.1', cursor: '@cognium/mcp-server@^0.8.1' })).join('\n'), /pin an exact release/);
  assert.match(checkPluginPin(repo({ claude: '@cognium/mcp-server@latest', cursor: '@cognium/mcp-server@latest' })).join('\n'), /pin an exact release/);
});

test('rejects configs that disagree', () => {
  assert.match(checkPluginPin(repo({ claude: '@cognium/mcp-server@0.8.1', cursor: '@cognium/mcp-server@0.8.0' })).join('\n'), /different versions/);
});

test('rejects a pin newer than the package, or with no changelog entry', () => {
  const problems = checkPluginPin(repo({ claude: '@cognium/mcp-server@0.10.0', version: '0.9.0' })).join('\n');
  assert.match(problems, /newer than packages\/mcp-server \(0\.9\.0\)/);
  assert.match(problems, /no entry in packages\/mcp-server\/CHANGELOG\.md/);
});

const smithery = (arg) => `startCommand:\n  type: stdio\n  commandFunction: |-\n    (config) => ({ command: 'npx', args: ['-y', '${arg}'] })\n`;

test('a smithery.yaml on the same pin passes', () => {
  const root = repo();
  writeFileSync(join(root, 'smithery.yaml'), smithery('@cognium/mcp-server@0.8.1'));
  assert.deepEqual(checkPluginPin(root), []);
});

test('rejects an unpinned smithery.yaml', () => {
  const root = repo();
  writeFileSync(join(root, 'smithery.yaml'), smithery('@cognium/mcp-server'));
  assert.match(checkPluginPin(root).join('\n'), /smithery\.yaml launches "@cognium\/mcp-server"; pin an exact release/);
});

test('rejects a smithery.yaml pin that differs from the plugin configs', () => {
  const root = repo();
  writeFileSync(join(root, 'smithery.yaml'), smithery('@cognium/mcp-server@0.9.0'));
  assert.match(checkPluginPin(root).join('\n'), /different versions: .*smithery\.yaml@0\.9\.0/);
});

test('this repository ships both plugin configs and they hold the pin', () => {
  assert.deepEqual(pluginConfigs(REPO), ['plugins/cognium-dev/.mcp.json', 'plugins/cognium-dev/mcp.json']);
  assert.deepEqual(checkPluginPin(REPO), []);
});
