import { describe, it, expect } from 'vitest';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cognium } from './helpers.js';

const POM = '<project><modelVersion>4.0.0</modelVersion><groupId>x</groupId><artifactId>app</artifactId><version>1</version>\n'
  + '<dependencies><dependency><groupId>com.example</groupId><artifactId>lib</artifactId><version>1.0.0</version></dependency></dependencies></project>';
const ADVISORY = {
  id: 'GHSA-test-0000-0001',
  modified: '2026-01-01T00:00:00Z',
  aliases: ['CVE-2026-0001'],
  summary: 'test advisory',
  affected: [{ package: { ecosystem: 'Maven', name: 'com.example:lib' }, ranges: [{ type: 'ECOSYSTEM', events: [{ introduced: '0' }, { fixed: '1.0.1' }] }] }],
};

describe('deps text output', () => {
  it('names the matched advisory id', () => {
    const root = mkdtempSync(join(tmpdir(), 'cognium-deps-'));
    try {
      mkdirSync(join(root, 'app'));
      mkdirSync(join(root, 'db'));
      writeFileSync(join(root, 'app', 'pom.xml'), POM);
      writeFileSync(join(root, 'db', 'GHSA-test-0000-0001.json'), JSON.stringify(ADVISORY));
      const r = cognium(['deps', join(root, 'app'), '--advisory-db', join(root, 'db')]);
      expect(r.stdout).toContain('  GHSA-test-0000-0001  com.example:lib@1.0.0');
      expect(r.stdout).not.toContain('?');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
