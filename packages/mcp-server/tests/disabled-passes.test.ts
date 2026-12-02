/**
 * Issue #73: `disabledPasses` was described as finding rule_ids, then handed
 * to circle-ir unchanged. The engine disables a pass by its pass name, so a
 * finding rule_id was ignored and the scan still reported the rule.
 */

import { describe, it, expect, afterAll } from 'vitest';
import { mkdtempSync, writeFileSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { ProjectCache } from '../src/cache.js';
import { buildServer } from '../src/server.js';
import type { ToolContext } from '../src/tools/types.js';
import { makeScanHandler, scanInputShape } from '../src/tools/scan.js';
import {
  disabledPassesError,
  enginePassIds,
  unknownDisabledPasses,
} from '../src/tools/disabled-passes.js';

interface ToolResultLike { content: Array<{ text: string }>; isError?: boolean }
const parseText = (r: ToolResultLike): { findings: Array<{ rule_id: string; pass: string }> } =>
  JSON.parse(r.content[0].text);

const FIXTURE = `
const express = require('express');
const { exec } = require('child_process');
const app = express();
app.get('/run', (req, res) => {
  exec(req.query.cmd, (err, stdout) => res.send(stdout));
});
app.listen(3000);
`;

describe('engine pass identifiers', () => {
  it('reads the names the installed engine disables, and not a finding rule_id', () => {
    const ids = enginePassIds();
    expect(ids.size).toBeGreaterThan(70);
    for (const pass of [
      'naming-convention',
      'todo-in-prod',
      'security-headers',
      'circular-dependency',
      'cross-service-taint',
      'require-entry-path',
    ]) {
      expect(ids.has(pass), pass).toBe(true);
    }
    expect(ids.has('missing-x-frame-options')).toBe(false);
    expect(ids.has('not-a-pass-token')).toBe(false);
  });

  it('reports an unknown value once and keeps a real pass identifier', () => {
    expect(unknownDisabledPasses([
      'naming-convention',
      'missing-x-frame-options',
      'missing-x-frame-options',
      'not-a-pass-token',
    ])).toEqual(['missing-x-frame-options', 'not-a-pass-token']);
  });

  it('names the pass that emitted a finding rule_id', () => {
    const text = disabledPassesError(
      ['missing-x-frame-options'],
      [{ rule_id: 'missing-x-frame-options', pass: 'security-headers' }],
    );
    expect(text).toContain('"missing-x-frame-options"');
    expect(text).toContain('"security-headers"');
    expect(text).toContain('pass field');
  });

  it('tells the caller how to obtain a pass identifier for an unknown token', () => {
    const text = disabledPassesError(['not-a-pass-token'], []);
    expect(text).toContain('"not-a-pass-token"');
    expect(text).toContain('pass field');
    expect(text).toContain('security-headers');
  });
});

describe('scan disabledPasses', () => {
  const root = mkdtempSync(join(tmpdir(), 'cognium-mcp-disabled-passes-'));
  const file = join(root, 'renamed.js');
  writeFileSync(file, FIXTURE, 'utf8');
  const ctx = { cache: new ProjectCache(4) } as ToolContext;
  const scan = makeScanHandler(ctx);

  afterAll(() => {
    rmSync(root, { recursive: true, force: true });
    ctx.cache.clear();
  });

  it('advertises pass identifiers on the scan tool', async () => {
    expect(scanInputShape.disabledPasses.description).toContain('pass identifier');
    expect(scanInputShape.disabledPasses.description).toContain('pass field');
    expect(scanInputShape.disabledPasses.description).toContain('security-headers');
    expect(scanInputShape.disabledPasses.description).not.toContain('rule_ids to disable');

    const server = buildServer({ allowedRoots: [root] });
    const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
    await server.connect(serverSide);
    const client = new Client({ name: 'disabled-passes', version: '0' });
    await client.connect(clientSide);
    try {
      const { tools } = await client.listTools();
      const scanTool = tools.find((tool) => tool.name === 'scan');
      const schema = scanTool?.inputSchema as {
        properties?: { disabledPasses?: { description?: string } };
      };
      const description = schema.properties?.disabledPasses?.description ?? '';
      expect(description).toContain('pass field');
      expect(description).toContain('security-headers');
      expect(description).not.toContain('rule_ids to disable');
    } finally {
      await client.close();
    }
  });

  it('rejects the finding rule_id, names its pass, and still disables that pass by name', async () => {
    const open = parseText(await scan({ path: file, language: 'javascript' }) as ToolResultLike);
    const header = open.findings.find((f) => f.rule_id === 'missing-x-frame-options');
    expect(header, 'fixture emits missing-x-frame-options').toBeTruthy();
    expect(header!.pass).toBe('security-headers');

    const byRule = await scan({
      path: file,
      language: 'javascript',
      disabledPasses: ['missing-x-frame-options'],
    }) as ToolResultLike;
    expect(byRule.isError).toBe(true);
    expect(byRule.content[0].text).toContain('"missing-x-frame-options"');
    expect(byRule.content[0].text).toContain('"security-headers"');
    expect(byRule.content[0].text.startsWith('Error:')).toBe(true);

    const mixed = await scan({
      path: file,
      language: 'javascript',
      disabledPasses: ['security-headers', 'missing-x-frame-options'],
    }) as ToolResultLike;
    expect(mixed.isError).toBe(true);
    expect(mixed.content[0].text).toContain('"security-headers"');

    const unknown = await scan({
      path: file,
      language: 'javascript',
      disabledPasses: ['not-a-pass-token'],
    }) as ToolResultLike;
    expect(unknown.isError).toBe(true);
    expect(unknown.content[0].text).toContain('"not-a-pass-token"');
    expect(unknown.content[0].text).toContain('pass field');
    expect(() => JSON.parse(unknown.content[0].text)).toThrow();

    const byPass = parseText(await scan({
      path: file,
      language: 'javascript',
      disabledPasses: ['security-headers'],
    }) as ToolResultLike);
    expect(byPass.findings.some((f) => f.rule_id === 'missing-x-frame-options')).toBe(false);
  }, 60_000);
});
