import { describe, it, expect } from 'vitest';
import { registryFromCircleIr, passesText } from '../src/passes.js';

describe('passes adapter', () => {
  it('uses circle-ir shippedPasses when it is exported (circle-ir 4.25)', () => {
    const entry = { number: '1', rule_id: 'sql-injection', category: 'security', cwe: ['CWE-89'], level: 'error', status: 'shipped', description: 'User input in SQL' };
    const read = registryFromCircleIr({ shippedPasses: (c?: string) => (c === undefined || c === 'security' ? [entry] : []) });
    expect(read).not.toBeNull();
    expect(read!('security')).toEqual([entry]);
    expect(passesText([entry])).toMatch(/SECURITY \(1 passes\)[\s\S]*sql-injection/);
  });
  it('falls back when the installed circle-ir has no registry export', () => {
    expect(registryFromCircleIr({})).toBeNull();
  });
});
