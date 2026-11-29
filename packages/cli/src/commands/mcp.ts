/**
 * `cognium mcp`: the one MCP server over stdio — the same server, and so the
 * same `tools/list`, as `npx @cognium/mcp-server`. It runs the server
 * package's own binary entry in this process.
 */
import type { Command } from 'commander';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

export function serverBinUrl(): string {
  const require_ = createRequire(import.meta.url);
  const entry = require_.resolve('@cognium/mcp-server');
  return pathToFileURL(join(dirname(entry), 'bin.js')).href;
}

export function registerMcpCommand(program: Command): void {
  program
    .command('mcp')
    .description('run the MCP server over stdio (the same server as npx @cognium/mcp-server)')
    .action(async () => {
      await import(serverBinUrl());
    });
}
