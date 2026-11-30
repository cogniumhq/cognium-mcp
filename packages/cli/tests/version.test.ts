import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { version } from '../src/version.js';
import { PKG, cognium } from './helpers.js';

describe('version', () => {
  it('src/version.ts matches package.json', () => {
    expect(version).toBe(JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8')).version);
  });
  it('version prints cognium, circle-ir, the server and the licence state', () => {
    const out = cognium(['version']).stdout;
    expect(out).toMatch(new RegExp(`^cognium ${version.replaceAll('.', '\\.')}$`, 'm'));
    expect(out).toMatch(/^circle-ir \d+\.\d+\.\d+/m);
    expect(out).toMatch(/^@cognium\/mcp-server \d/m);
    expect(out).toMatch(/^licence state: floor/m);
  });
  it('--version prints the same', () => {
    expect(cognium(['--version']).stdout).toBe(cognium(['version']).stdout);
  });
  it('the mcp command resolves the server binary', async () => {
    const { serverBinUrl } = await import('../src/commands/mcp.js');
    expect(serverBinUrl()).toMatch(/mcp-server\/dist\/bin\.js$/);
  });
});
