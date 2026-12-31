import { describe, it, expect } from 'vitest';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cognium } from './helpers.js';

describe('deps snapshot --ecosystem', () => {
  for (const value of ['nosuch', 'maven,nosuch']) {
    it(`${value} is a usage error before any download`, () => {
      const dir = mkdtempSync(join(tmpdir(), 'cognium-snap-'));
      for (const args of [
        ['deps', 'snapshot', '--ecosystem', value, dir],
        ['deps', 'snapshot', dir, '--ecosystem', value],
      ]) {
        const r = cognium(args);
        expect(r.code, r.stderr).toBe(2);
        expect(r.stderr).toContain('nosuch');
        expect(r.stderr).toContain('maven,npm');
        expect(r.stderr).not.toContain('downloading');
      }
    });
  }
});
