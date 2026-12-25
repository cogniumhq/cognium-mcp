import { describe, it, expect } from 'vitest';
import { cognium } from './helpers.js';

describe('deps --ecosystem naming nothing', () => {
  for (const value of ['', ',']) {
    it(`${JSON.stringify(value)} is a usage error: exit 2, stderr names maven,npm, empty stdout`, () => {
      const r = cognium(['deps', '.', '--ecosystem', value]);
      expect(r.code, r.stderr).toBe(2);
      expect(r.stderr).toContain('maven,npm');
      expect(r.stdout).toBe('');
    });
  }
});
