/**
 * the CLI and the MCP tool give the same answer on the same
 * pin. `deps` calls the tool's handler, so it is equal by construction; `scan`
 * is compared on the finding set (file, line, rule), the part both shapes
 * carry. deadcode / reach / depcalls: see CHANGELOG 5.0.0 (shapes not yet one).
 */
import { describe, it, expect } from 'vitest';
import { join } from 'node:path';
import { callServerTool } from '../src/mcp-client.js';
import { cognium, FIX } from './helpers.js';

const key = (file: string, line: number, rule: string) => `${file}|${line}|${rule}`;

describe('one answer', () => {
  for (const dir of ['vuln', 'clean']) {
    it(`scan ${dir}: the same findings as MCP scan`, async () => {
      const root = join(FIX, dir);
      const cli = JSON.parse(cognium(['scan', root, '-f', 'json', '-q']).stdout) as {
        results: Array<{ file: string; vulnerabilities: Array<{ type: string; line: number }> }>;
      };
      const cliSet = new Set(cli.results.flatMap((r) => r.vulnerabilities.map((v) => key(r.file, v.line, v.type))));
      const mcp = await callServerTool('scan', { path: root });
      const s = mcp.structured as {
        findings: Array<{ file: string; line: number; rule_id: string }>;
        taintFlows: Array<{ file: string; sink_line: number; sink_type: string }>;
      };
      const mcpSet = new Set([
        ...s.findings.map((f) => key(f.file, f.line, f.rule_id)),
        ...s.taintFlows.map((t) => key(t.file, t.sink_line, t.sink_type)),
      ]);
      expect([...cliSet].sort()).toEqual([...mcpSet].sort());
    });
  }

  it('deps: the analyze_dependencies answer, unchanged', async () => {
    const root = join(FIX, 'vuln');
    const cli = cognium(['deps', root, '-f', 'json']);
    const mcp = await callServerTool('analyze_dependencies', { project_root: root });
    if (mcp.isError) {
      // No snapshot in the fixture: both refuse the same way.
      expect(cli.code).toBe(2);
      expect(cli.stderr).toContain(mcp.text);
    } else {
      const strip = (o: Record<string, unknown>) => { const { analysisMs: _a, cacheHit: _c, ...rest } = o; return rest; };
      expect(strip(JSON.parse(cli.stdout))).toEqual(strip(mcp.structured!));
    }
  });
});
