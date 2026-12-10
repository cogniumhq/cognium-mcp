/**
 * `scan --category security` leaves out the `hardening` rules (log injection,
 * weak hash, wildcard CORS, ...); `--category security,hardening` and
 * `--category hardening` report them. Without `--category` nothing is
 * filtered, and a `categories` list in cognium.config.json that names
 * `security` keeps reporting them.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { cognium } from './helpers.js';
import { categoriesFromConfig, filterCategory, isHardeningPass, isHardeningType, parseCategory, withHardeningCategory } from '../src/engine/hardening.js';

/** One project with a finding of every placement the category decides. */
const PLACEMENT_FILES: Record<string, string> = {
  'views.py': [
    'from django.http import HttpResponse',
    'from django.views.decorators.csrf import csrf_exempt',
    '',
    '',
    '@csrf_exempt',
    'def transfer(request):',
    "    return HttpResponse('ok')",
    '',
  ].join('\n'),
  'server.js': [
    "const express = require('express');",
    'const app = express();',
    '',
    "app.get('/open', (req, res) => {",
    "  res.setHeader('Access-Control-Allow-Origin', '*');",
    "  res.send('ok');",
    '});',
    '',
    "app.get('/echo', (req, res) => {",
    "  res.setHeader('Access-Control-Allow-Origin', req.headers.origin);",
    "  res.setHeader('Access-Control-Allow-Credentials', 'true');",
    "  res.send('ok');",
    '});',
    '',
    "app.post('/login', (req, res) => {",
    '  const password = req.body.password;',
    "  console.log('login with password', password);",
    "  res.send('done');",
    '});',
    'app.listen(3000);',
    '',
  ].join('\n'),
};

/** Only a hardening finding (weak hash) and nothing else in the security category. */
const WEAK_FILES: Record<string, string> = {
  'digest.py': [
    'import hashlib',
    '',
    '',
    'def digest(data):',
    '    return hashlib.md5(data.encode()).hexdigest()',
    '',
  ].join('\n'),
};

/** Two files: one route reaches a log call and another reaches a shell call in a second file. */
const CROSS_FILES: Record<string, string> = {
  'app.py': [
    'from flask import Flask, request',
    'from helpers import write_log, run_command',
    '',
    'app = Flask(__name__)',
    '',
    '',
    "@app.route('/a')",
    'def a():',
    "    name = request.args.get('name')",
    '    write_log(name)',
    "    return 'ok'",
    '',
    '',
    "@app.route('/b')",
    'def b():',
    "    cmd = request.args.get('cmd')",
    '    run_command(cmd)',
    "    return 'ok'",
    '',
  ].join('\n'),
  'helpers.py': [
    'import logging',
    'import os',
    '',
    'log = logging.getLogger(__name__)',
    '',
    '',
    'def write_log(value):',
    "    log.info('value ' + value)",
    '',
    '',
    'def run_command(value):',
    "    os.system('ls ' + value)",
    '',
  ].join('\n'),
};

let base: string;
let place: string;
let weak: string;
let cross: string;
let empty: string;

function project(name: string, files: Record<string, string>): string {
  const dir = join(base, name);
  mkdirSync(dir);
  for (const [file, text] of Object.entries(files)) writeFileSync(join(dir, file), text);
  return dir;
}

interface Json {
  results: Array<{ vulnerabilities: Array<{ category: string; type: string }> }>;
  cross_file_taint_paths?: Array<{ sink: { type: string } }>;
}

let seq = 0;
/** Scan `dir` (the working directory, so a config file there applies) and return the finding types. */
function scan(dir: string, ...extra: string[]) {
  const out = join(base, `report-${seq++}.json`);
  const run = cognium(['scan', '.', '-f', 'json', '-q', '-o', out, ...extra], {}, dir);
  const report = JSON.parse(readFileSync(out, 'utf8')) as Json;
  return {
    code: run.code,
    types: new Set(report.results.flatMap(r => r.vulnerabilities.map(v => v.type))),
    paths: (report.cross_file_taint_paths ?? []).map(p => p.sink.type),
  };
}

beforeAll(() => {
  base = mkdtempSync(join(tmpdir(), 'cog-hardening-'));
  place = project('place', PLACEMENT_FILES);
  weak = project('weak', WEAK_FILES);
  cross = project('cross', CROSS_FILES);
  empty = project('empty', {});
});
afterAll(() => rmSync(base, { recursive: true, force: true }));

describe('hardening classifier', () => {
  it('names the moved rules explicitly', () => {
    for (const t of ['log_injection', 'crlf', 'external_taint_escape', 'trust_boundary', 'cache_poisoning',
      'weak-hash', 'weak_hash', 'weak-random', 'weak-crypto', 'insecure-cookie', 'sensitive-data-in-log',
      'cors-wildcard-origin', 'cors-http-origin', 'missing-x-frame-options', 'xfo-csp-mismatch',
      'html-missing-sri', 'html-javascript-uri', 'plaintext-password-storage']) {
      expect(isHardeningType(t), t).toBe(true);
      expect(filterCategory('security', t), t).toBe('hardening');
    }
  });

  it('keeps attacker-reachable rules in security, and does not match by prefix', () => {
    for (const t of ['command_injection', 'sql_injection', 'xss', 'ssrf', 'mass_assignment', 'idor',
      'csrf-protection-disabled', 'csrf-samesite-none-session', 'cors-reflected-origin', 'cors-null-origin',
      'cleartext-transmission', 'hardcoded-credential', 'html-a-rule-not-named', 'cors-another-rule',
      'cross-file-log_injection', 'external-taint', undefined]) {
      expect(isHardeningType(t), String(t)).toBe(false);
      expect(filterCategory('security', t), String(t)).toBe('security');
    }
  });

  it('only moves findings of the security category', () => {
    expect(filterCategory('reliability', 'log_injection')).toBe('reliability');
    expect(filterCategory('Security', 'log_injection')).toBe('hardening');
  });

  it('lists the pass-registry spellings for `passes hardening`', () => {
    for (const p of ['log-injection', 'trust-boundary', 'external-taint', 'crlf', 'weak-hash', 'cors-http-origin']) {
      expect(isHardeningPass(p), p).toBe(true);
    }
    for (const p of ['sql-injection', 'csrf-protection-disabled', 'cors-reflected-origin']) {
      expect(isHardeningPass(p), p).toBe(false);
    }
  });

  it('moves only the hardening passes of the security category into hardening (the listing used by the older passes fallback too)', () => {
    const entries = [
      { rule_id: 'weak-hash', category: 'security' },
      { rule_id: 'sql-injection', category: 'security' },
      { rule_id: 'weak-hash', category: 'reliability' },
    ];
    expect(withHardeningCategory(entries).map(e => e.category)).toEqual(['hardening', 'security', 'reliability']);
  });

  it('a config list that names security also selects hardening', () => {
    expect(categoriesFromConfig(['security', 'reliability'])).toEqual(['security', 'reliability', 'hardening']);
    expect(categoriesFromConfig(['Security', 'hardening'])).toEqual(['security', 'hardening']);
    expect(categoriesFromConfig(['reliability'])).toEqual(['reliability']);
  });
});

describe('scan --category: single-file findings', () => {
  it('without --category, every finding is reported', () => {
    const { types } = scan(place);
    for (const t of ['log_injection', 'crlf', 'sensitive-data-in-log', 'cors-wildcard-origin',
      'cors-reflected-origin', 'csrf-protection-disabled']) {
      expect(types.has(t), t).toBe(true);
    }
  });

  it('--category security leaves out hardening and keeps CORS reflection and CSRF', () => {
    const { types } = scan(place, '--category', 'security');
    for (const t of ['log_injection', 'crlf', 'sensitive-data-in-log', 'cors-wildcard-origin', 'missing-x-frame-options']) {
      expect(types.has(t), t).toBe(false);
    }
    for (const t of ['cors-reflected-origin', 'csrf-protection-disabled']) {
      expect(types.has(t), t).toBe(true);
    }
  });

  it('--category security,hardening brings them back', () => {
    const { types } = scan(place, '--category', 'security,hardening');
    for (const t of ['log_injection', 'crlf', 'sensitive-data-in-log', 'cors-wildcard-origin',
      'cors-reflected-origin', 'csrf-protection-disabled']) {
      expect(types.has(t), t).toBe(true);
    }
  });

  it('--category hardening reports only the hardening rules', () => {
    const { types } = scan(place, '--category', 'hardening');
    for (const t of ['log_injection', 'sensitive-data-in-log', 'cors-wildcard-origin']) {
      expect(types.has(t), t).toBe(true);
    }
    for (const t of ['cors-reflected-origin', 'csrf-protection-disabled']) {
      expect(types.has(t), t).toBe(false);
    }
  });
});

describe('scan --category: cross-file taint paths', () => {
  it('--category security drops the log path and keeps the command path', () => {
    expect(scan(cross, '--category', 'security').paths).toEqual(['command_injection']);
  });

  it('--category security,hardening keeps both', () => {
    expect(scan(cross, '--category', 'security,hardening').paths.sort()).toEqual(['command_injection', 'log_injection']);
  });

  it('--category hardening keeps only the log path', () => {
    expect(scan(cross, '--category', 'hardening').paths).toEqual(['log_injection']);
  });

  it('no --category keeps both', () => {
    expect(scan(cross).paths.sort()).toEqual(['command_injection', 'log_injection']);
  });
});

describe('scan --category: SARIF output', () => {
  function ruleIds(dir: string, ...extra: string[]): string[] {
    const out = join(base, `sarif-${seq++}.sarif`);
    cognium(['scan', '.', '-f', 'sarif', '-q', '-o', out, ...extra], {}, dir);
    const sarif = JSON.parse(readFileSync(out, 'utf8')) as { runs: Array<{ results: Array<{ ruleId: string }> }> };
    return sarif.runs[0].results.map(r => r.ruleId);
  }

  it('--category security: the SARIF results have no hardening rule, and the command path stays', () => {
    const ids = ruleIds(cross, '--category', 'security');
    expect(ids.some(id => id.includes('command_injection'))).toBe(true);
    expect(ids.some(id => id.includes('log_injection'))).toBe(false);
    // The log path is reported when no category is given, so its absence above is the filter at work.
    expect(ruleIds(cross).some(id => id.includes('log_injection'))).toBe(true);
  });

  it('--category security,hardening: the SARIF results have them', () => {
    const ids = ruleIds(cross, '--category', 'security,hardening');
    expect(ids.some(id => id.includes('log_injection'))).toBe(true);
    expect(ids.some(id => id.includes('command_injection'))).toBe(true);
  });

  it('a hardening finding keeps its rule id and is reported under security,hardening only', () => {
    expect(ruleIds(place, '--category', 'security')).not.toContain('cors-wildcard-origin');
    expect(ruleIds(place, '--category', 'security,hardening')).toContain('cors-wildcard-origin');
  });
});

describe('scan --category: exit code', () => {
  it('--category security exits 0 when only hardening findings exist', () => {
    expect(scan(weak, '--category', 'security').code).toBe(0);
  });

  it('--category security,hardening, --category hardening and no --category exit 1', () => {
    expect(scan(weak, '--category', 'security,hardening').code).toBe(1);
    expect(scan(weak, '--category', 'hardening').code).toBe(1);
    expect(scan(weak).code).toBe(1);
  });
});

describe('cognium.config.json categories', () => {
  function withConfig(dir: string, categories: string[]) {
    writeFileSync(join(dir, 'cognium.config.json'), JSON.stringify({ version: '1.0', categories }));
  }
  afterAll(() => rmSync(join(weak, 'cognium.config.json'), { force: true }));

  it('a config that names security, written before hardening existed, still reports hardening findings', () => {
    withConfig(weak, ['security']);
    const { types, code } = scan(weak);
    expect(types.has('weak-hash')).toBe(true);
    expect(code).toBe(1);
  });

  it('--category on the command line overrides the config', () => {
    withConfig(weak, ['security']);
    const { types, code } = scan(weak, '--category', 'security');
    expect(types.has('weak-hash')).toBe(false);
    expect(code).toBe(0);
  });

  it('a config that names security and hardening reports them', () => {
    withConfig(weak, ['security', 'hardening']);
    expect(scan(weak).types.has('weak-hash')).toBe(true);
  });

  it('a config that does not name security is unchanged', () => {
    withConfig(weak, ['reliability']);
    expect(scan(weak).types.has('weak-hash')).toBe(false);
  });
});

describe('unknown category names', () => {
  it('--category with an unknown name exits 2 and lists the valid names', () => {
    const run = cognium(['scan', '.', '-q', '--category', 'securty'], {}, weak);
    expect(run.code).toBe(2);
    expect(run.stderr).toContain("unknown category 'securty'");
    expect(run.stderr).toContain('Valid categories: security, hardening');
  });

  it('--category with an unknown name among valid ones exits 2', () => {
    expect(cognium(['scan', '.', '-q', '--category', 'security,hardning'], {}, weak).code).toBe(2);
  });

  it('--category with no value exits 2', () => {
    expect(cognium(['scan', '.', '-q', '--category'], {}, weak).code).toBe(2);
  });

  it('a config with an unknown category exits 2', () => {
    writeFileSync(join(weak, 'cognium.config.json'), JSON.stringify({ version: '1.0', categories: ['securty'] }));
    try {
      const run = cognium(['scan', '.', '-q'], {}, weak);
      expect(run.code).toBe(2);
      expect(run.stderr).toContain("unknown category 'securty'");
    } finally {
      rmSync(join(weak, 'cognium.config.json'), { force: true });
    }
  });

  it('a config whose categories is not a list exits 2', () => {
    writeFileSync(join(weak, 'cognium.config.json'), JSON.stringify({ version: '1.0', categories: 'security' }));
    try {
      const run = cognium(['scan', '.', '-q'], {}, weak);
      expect(run.code).toBe(2);
      expect(run.stderr).toContain('"categories" must be a list of category names');
    } finally {
      rmSync(join(weak, 'cognium.config.json'), { force: true });
    }
  });

  it('a config with a non-string category exits 2', () => {
    writeFileSync(join(weak, 'cognium.config.json'), JSON.stringify({ version: '1.0', categories: ['security', 3] }));
    try {
      const run = cognium(['scan', '.', '-q'], {}, weak);
      expect(run.code).toBe(2);
      expect(run.stderr).toContain('"categories" must be a list of category names');
    } finally {
      rmSync(join(weak, 'cognium.config.json'), { force: true });
    }
  });

  it('parseCategory and categoriesFromConfig accept the valid names, in any case', () => {
    expect(parseCategory('Security, HARDENING')).toBe('security,hardening');
    expect(parseCategory(undefined)).toBeUndefined();
    expect(() => parseCategory('nonsense')).toThrow(/unknown category 'nonsense'/);
    expect(() => parseCategory(' ')).toThrow(/requires a value/);
    expect(() => categoriesFromConfig(['security', 'nonsense'])).toThrow(/unknown category/);
    expect(() => categoriesFromConfig('security')).toThrow(/must be a list/);
  });
});

describe('scan text summary', () => {
  function summary(dir: string, ...extra: string[]): string {
    return cognium(['scan', '.', ...extra], {}, dir).stdout;
  }

  it('--category hardening says hardening finding(s)', () => {
    expect(summary(weak, '--category', 'hardening')).toMatch(/Found \d+ hardening finding\(s\)/);
  });

  it('a category list that includes security says security finding(s); one without it says hardening', () => {
    expect(summary(weak, '--category', 'security,hardening')).toMatch(/Found \d+ security finding\(s\)/);
    expect(summary(weak, '--category', 'hardening,reliability')).toMatch(/Found \d+ hardening finding\(s\)/);
  });

  it('no --category and --category security,hardening still say security finding(s), as before', () => {
    expect(summary(weak)).toMatch(/Found \d+ security finding\(s\)/);
    expect(summary(place, '--category', 'security,hardening')).toMatch(/Found \d+ security finding\(s\)/);
  });
});

describe('cognium init and cognium passes', () => {
  it('init writes the hardening category', () => {
    const run = cognium(['init'], {}, empty);
    expect(run.code).toBe(0);
    const config = JSON.parse(readFileSync(join(empty, 'cognium.config.json'), 'utf8')) as { categories: string[] };
    expect(config.categories).toEqual(['security', 'hardening', 'reliability', 'performance', 'maintainability', 'architecture']);
  });

  it('passes hardening lists the hardening passes and not the CSRF or reflected-origin ones', () => {
    const { stdout, code } = cognium(['passes', 'hardening']);
    expect(code).toBe(0);
    expect(stdout).toMatch(/HARDENING \(\d+ passes\)/);
    for (const id of ['log-injection', 'weak-hash', 'sensitive-data-in-log', 'cors-wildcard-origin']) {
      expect(stdout, id).toContain(id);
    }
    for (const id of ['csrf-protection-disabled', 'cors-reflected-origin', 'sql-injection']) {
      expect(stdout, id).not.toContain(id);
    }
  });

  it('passes security leaves the hardening passes out, and passes lists them under HARDENING', () => {
    const security = cognium(['passes', 'security']).stdout;
    expect(security).toContain('sql-injection');
    for (const id of ['log-injection', 'weak-hash', 'sensitive-data-in-log', 'cors-wildcard-origin']) {
      expect(security, id).not.toContain(id);
    }
    for (const id of ['csrf-protection-disabled', 'cors-reflected-origin']) {
      expect(security, id).toContain(id);
    }
    const all = cognium(['passes']).stdout;
    expect(all).toMatch(/HARDENING \(\d+ passes\)/);
    expect(all).toMatch(/SECURITY \(\d+ passes\)/);
    expect(all.indexOf('SECURITY (')).toBeLessThan(all.indexOf('HARDENING ('));
  });

  it('passes --json gives the hardening passes the category hardening', () => {
    const { stdout, code } = cognium(['passes', 'hardening', '--json']);
    expect(code).toBe(0);
    const entries = JSON.parse(stdout) as Array<{ rule_id: string; category: string }>;
    expect(entries.length).toBeGreaterThan(0);
    expect(entries.every(e => e.category === 'hardening')).toBe(true);
  });

  it('passes with an unknown category prints the valid categories, hardening included', () => {
    const { stdout } = cognium(['passes', 'nonsense']);
    expect(stdout).toContain('No passes found for category: nonsense');
    expect(stdout).toContain('Valid categories: security, hardening, reliability');
  });
});
