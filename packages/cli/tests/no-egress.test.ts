/**
 * Acceptance A9 (CI form): in state 0 no base command opens a connection.
 * Each command runs with a preload that makes every socket connect throw;
 * a command that tried would fail. `deps snapshot` is the one exception.
 */
import { describe, it, expect } from 'vitest';
import { writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cognium, FIX } from './helpers.js';

const dir = mkdtempSync(join(tmpdir(), 'cognium-egress-'));
const guard = join(dir, 'no-net.cjs');
writeFileSync(guard, `
const net = require('node:net');
const boom = () => { process.stderr.write('EGRESS ATTEMPT\\n'); process.exit(99); };
net.Socket.prototype.connect = boom;
globalThis.fetch = boom;
`);
const env = { NODE_OPTIONS: `--require ${guard}` };

const COMMANDS: string[][] = [
  ['scan', join(FIX, 'vuln'), '-q', '-f', 'json'],
  ['metrics', join(FIX, 'vuln'), '-q', '-f', 'json'],
  ['sbom', join(FIX, 'vuln')],
  ['deadcode', join(FIX, 'vuln'), '-l', 'java', '-f', 'json'],
  ['entries', join(FIX, 'vuln'), '-l', 'java', '-f', 'json'],
  ['passes'],
  ['version'],
  ['doctor'],
  ['license', 'show'],
  ['deps', join(FIX, 'vuln')],
];

describe('no egress in state 0', () => {
  for (const c of COMMANDS) {
    it(c.slice(0, 1).join(' '), () => {
      const r = cognium(c, env);
      expect(r.stderr).not.toMatch(/EGRESS ATTEMPT/);
      expect(r.code).not.toBe(99);
    });
  }
});

describe('the guard works', () => {
  it('deps snapshot trips it: the one base command that uses the network', () => {
    const r = cognium(['deps', 'snapshot', dir, '--ecosystem', 'npm'], env);
    expect(r.stderr).toMatch(/\(network\)/);
    expect(r.stderr).toMatch(/EGRESS ATTEMPT/);
  });
});
