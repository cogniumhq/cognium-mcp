/** recheck refuses a run that judged nothing it was asked about. */
import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { cognium } from './helpers.js';

const VULN = `import { query } from './db.js';
export async function findOrders(req, res) {
  const customer = req.query.customer;
  const rows = await query("SELECT * FROM orders WHERE customer = '" + customer + "'");
  res.json(rows);
}
`;
const FIXED = `import { Pool } from 'pg';
const pool = new Pool();
export async function findOrders(req, res) {
  const customer = req.query.customer;
  if (typeof customer !== 'string' || customer.length === 0) {
    res.status(400).json({ error: 'missing customer' });
    return;
  }
  const rows = await pool.query('SELECT * FROM orders WHERE customer = $1', [customer]);
  res.json(rows.rows);
}
`;

let root = '';
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'cog-recheck-paths-'));
  mkdirSync(join(root, 'src'), { recursive: true });
  writeFileSync(join(root, 'src', 'orders.js'), VULN);
});
afterEach(() => { rmSync(root, { recursive: true, force: true }); });

describe('recheck --changed paths', () => {
  it('refuses exit 2 when no changed file resolves under the scanned root', () => {
    const base = cognium(['recheck', './src', '--changed', 'src/orders.js', '-o', 'before.json'], {}, root);
    expect(base.code).toBe(0);
    const r = cognium(['recheck', './src', '--changed', 'src/orders.js', '--baseline', 'before.json'], {}, root);
    expect(r.code).toBe(2);
    expect(r.stderr).toMatch(/none of the changed files could be analysed/);
    expect(r.stderr).toMatch(/src\/orders\.js \(not present\)/);
  });

  it('still passes a correct invocation with a gone verdict', () => {
    const base = cognium(['recheck', '.', '--changed', 'src/orders.js', '-o', 'before.json'], {}, root);
    expect(base.code).toBe(0);
    writeFileSync(join(root, 'src', 'orders.js'), FIXED);
    const r = cognium(['recheck', '.', '--changed', 'src/orders.js', '--baseline', 'before.json'], {}, root);
    expect(r.code).toBe(0);
    const report = JSON.parse(r.stdout);
    expect(report.summary).toMatchObject({ gone: 1, newHigh: 0 });
  });

  it('still reports gone when the change deletes the file', () => {
    const base = cognium(['recheck', '.', '--changed', 'src/orders.js', '-o', 'before.json'], {}, root);
    expect(base.code).toBe(0);
    rmSync(join(root, 'src', 'orders.js'));
    const r = cognium(['recheck', '.', '--changed', 'src/orders.js', '--baseline', 'before.json'], {}, root);
    expect(r.code).toBe(0);
    const report = JSON.parse(r.stdout);
    expect(report.summary.gone).toBe(1);
    expect(report.verdicts[0].reason).toBe('file-removed');
  });
});
