/**
 * One row per floor tool: how the end-to-end suite calls it.
 *
 * `valid` is a call that must succeed on the fixtures; `check` is what its
 * answer must say beyond its schema. `missing` names a required argument
 * to leave out and `wrongType` an argument to send with the wrong JSON type.
 * `outside` lists each path-carrying argument, with the call that points it
 * outside the allowed roots.
 */

import { expect } from 'vitest';
import { FX } from './helpers.js';

export interface CaseContext {
  /** A finding id from `scan` on the TypeScript fixture. */
  readonly findingId: string;
  /** A jar for `org.example.e2e:parsekit`, under an allowed root. */
  readonly jarPath: string;
  /** A directory that exists and is outside every allowed root. */
  readonly outside: string;
}

export interface ToolCase {
  readonly name: string;
  /** A short label for the valid call, for the test title. */
  readonly label: string;
  readonly valid: (c: CaseContext) => Record<string, unknown>;
  readonly check?: (answer: Record<string, any>, c: CaseContext) => void;
  /** A required argument to drop; `null` for a tool with none. */
  readonly missing: string | null;
  readonly wrongType: readonly [field: string, value: unknown];
  readonly outside: ReadonlyArray<readonly [arg: string, args: (c: CaseContext) => Record<string, unknown>]>;
  /**
   * The answer depends on session state, so a second session or a second
   * call need not agree with the first (`refresh` reports what it cleared).
   */
  readonly stateful?: boolean;
}

const ts = FX.typescript;
const java = FX.java;

export const TOOL_CASES: readonly ToolCase[] = [
  {
    name: 'scan',
    label: 'the TypeScript project',
    valid: () => ({ path: ts }),
    check: (a) => {
      expect(a.projectRoot).toBe(ts);
      expect(a.fileCount).toBe(5);
      expect(a.summary.byTaintSinkType).toEqual({ sql_injection: 1 });
      expect(a.findings.length).toBeGreaterThan(0);
    },
    missing: 'path',
    wrongType: ['path', 42],
    outside: [['path', (c) => ({ path: c.outside })]],
  },
  {
    name: 'explain_finding',
    label: 'a finding scan returned',
    valid: (c) => ({ project_root: ts, finding_id: c.findingId }),
    check: (a, c) => {
      expect(a.finding.id).toBe(c.findingId);
      expect(a.rule).toBeTypeOf('object');
    },
    missing: 'finding_id',
    wrongType: ['finding_id', ['not', 'a', 'string']],
    outside: [['project_root', (c) => ({ project_root: c.outside, finding_id: c.findingId })]],
  },
  {
    name: 'taint_paths',
    label: 'the Java project',
    valid: () => ({ project_root: java }),
    check: (a) => {
      expect(a.totalMatching).toBe(1);
      expect(JSON.stringify(a.paths)).toContain('AdminServlet.java');
    },
    missing: 'project_root',
    wrongType: ['max_paths', 'fifty'],
    outside: [
      ['project_root', (c) => ({ project_root: c.outside })],
      ['sink_file', (c) => ({ project_root: java, sink_file: `${c.outside}/Sink.java` })],
      ['source_file', (c) => ({ project_root: java, source_file: `${c.outside}/Source.java` })],
    ],
  },
  {
    name: 'list_entry_points',
    label: 'the TypeScript project',
    valid: () => ({ project_root: ts }),
    check: (a) => {
      expect(a.totalEntryPoints).toBeGreaterThanOrEqual(1);
      expect(a.byFramework.express).toBeGreaterThanOrEqual(1);
    },
    missing: 'project_root',
    wrongType: ['language', 7],
    outside: [['project_root', (c) => ({ project_root: c.outside })]],
  },
  {
    name: 'check_sanitizer',
    label: 'a known HTML escaper',
    valid: () => ({ function_qualified_name: 'escapeHtml', sink_type: 'xss' }),
    check: (a) => {
      expect(a.isValidSanitizer).toBeTypeOf('boolean');
      expect(a.function).toBe('escapeHtml');
      expect(a.sink_type).toBe('xss');
    },
    missing: 'sink_type',
    wrongType: ['function_qualified_name', { name: 'escapeHtml' }],
    outside: [],
  },
  {
    name: 'describe_sink',
    label: 'sql_injection',
    valid: () => ({ sink_type: 'sql_injection' }),
    check: (a) => {
      expect(a.sink_type).toBe('sql_injection');
      expect(a.cwe).toBe('CWE-89');
      // `sanitizers` is deduplicated and cut at 50; `sanitizerCount` counts
      // every pattern before either (see the PR body).
      expect(new Set(a.sanitizers).size).toBe(a.sanitizers.length);
      expect(a.sanitizerCount).toBeGreaterThanOrEqual(a.sanitizers.length);
    },
    missing: 'sink_type',
    wrongType: ['sink_type', 89],
    outside: [],
  },
  {
    name: 'describe_source',
    label: 'http_param',
    valid: () => ({ source_type: 'http_param' }),
    check: (a) => {
      expect(a.source_type).toBe('http_param');
      expect(a.totalPatterns).toBeGreaterThan(0);
    },
    missing: 'source_type',
    wrongType: ['source_type', true],
    outside: [],
  },
  {
    name: 'attack_surface_summary',
    label: 'the Java project',
    valid: () => ({ project_root: java }),
    check: (a) => {
      expect(a.projectRoot).toBe(java);
      expect(JSON.stringify(a.sinks)).toContain('command_injection');
    },
    missing: 'project_root',
    wrongType: ['project_root', null],
    outside: [['project_root', (c) => ({ project_root: c.outside })]],
  },
  {
    name: 'list_reachable_sinks',
    label: 'the Java project',
    valid: () => ({ project_root: java }),
    check: (a) => {
      expect(a.totalReachable).toBeGreaterThanOrEqual(1);
      expect(a.bySinkType.command_injection).toBeGreaterThanOrEqual(1);
    },
    missing: 'project_root',
    wrongType: ['min_confidence', 'high'],
    outside: [['project_root', (c) => ({ project_root: c.outside })]],
  },
  {
    name: 'find_similar',
    label: 'a finding scan returned',
    valid: (c) => ({ project_root: ts, finding_id: c.findingId, match_by: 'rule' }),
    check: (a, c) => {
      expect(a.anchor.id).toBe(c.findingId);
      expect(a.matchBy).toBe('rule');
    },
    missing: 'project_root',
    wrongType: ['max_results', '10'],
    outside: [['project_root', (c) => ({ project_root: c.outside, finding_id: c.findingId })]],
  },
  {
    name: 'find_callers',
    label: 'a Java method called through a class and an interface',
    valid: () => ({ project_root: java, symbol: 'org.example.e2e.shop.Polite.greet' }),
    check: (a) => {
      const tiers = (a.answers as Array<{ tier: string; site?: { inMethod?: string } }>).map((x) => `${x.tier}:${x.site?.inMethod}`);
      expect(tiers).toContain('exact:welcome');
      expect(tiers).toContain('polymorphic:welcomeAny');
    },
    missing: 'project_root',
    wrongType: ['limit', 'ten'],
    outside: [
      ['project_root', (c) => ({ project_root: c.outside, symbol: 'x.Y.z' })],
      [
        'site.file',
        (c) => ({ project_root: java, site: { file: `${c.outside}/Front.java`, line: 7, method_name: 'greet' } }),
      ],
    ],
  },
  {
    name: 'find_callees',
    label: 'a Java method with one call',
    valid: () => ({ project_root: java, symbol: 'org.example.e2e.shop.Front.welcome' }),
    check: (a) => {
      expect(a.answers).toHaveLength(1);
      expect(a.answers[0]).toMatchObject({ target: 'org.example.e2e.shop.Polite.greet', tier: 'exact' });
    },
    missing: 'project_root',
    wrongType: ['tiers', 'exact'],
    outside: [['project_root', (c) => ({ project_root: c.outside, symbol: 'x.Y.z' })]],
  },
  {
    name: 'dependency_calls',
    label: 'a Maven artifact, from a jar',
    valid: (c) => ({ project_root: java, artifact: 'org.example.e2e:parsekit', jar_path: c.jarPath }),
    check: (a, c) => {
      expect(a.projectRoot).toBe(java);
      expect(a.jar).toBe(c.jarPath);
      expect(a.packageSource).toBe('jar');
      expect(JSON.stringify(a)).toContain('Catalog.java');
    },
    missing: 'artifact',
    wrongType: ['artifact', 1],
    outside: [
      ['project_root', (c) => ({ project_root: c.outside, artifact: 'org.example.e2e:parsekit' })],
      ['jar_path', (c) => ({ project_root: java, artifact: 'org.example.e2e:parsekit', jar_path: `${c.outside}/p.jar` })],
      [
        'maven_repo_dir',
        (c) => ({ project_root: java, artifact: 'org.example.e2e:parsekit:1.2.0', maven_repo_dir: c.outside }),
      ],
    ],
  },
  {
    name: 'find_dead_code',
    label: 'the TypeScript project',
    valid: () => ({ project_root: ts }),
    check: (a) => {
      expect(a.language).toBe('typescript');
      expect(a.summary.dead).toBe(1);
      expect(JSON.stringify(a.facts)).toContain('unreachedHelper');
    },
    missing: 'project_root',
    wrongType: ['root_kinds', 'main'],
    outside: [['project_root', (c) => ({ project_root: c.outside })]],
  },
  {
    name: 'removal_reach',
    label: 'a head that removed an exported function',
    valid: () => ({ project_root: ts, baseline_root: FX.typescriptBase }),
    check: (a) => {
      expect(a.baselineRoot).toBe(FX.typescriptBase);
      expect(JSON.stringify(a)).toContain('legacyTitle');
    },
    missing: 'baseline_root',
    wrongType: ['limit', 'all'],
    outside: [
      ['project_root', (c) => ({ project_root: c.outside, baseline_root: FX.typescriptBase })],
      ['baseline_root', (c) => ({ project_root: ts, baseline_root: c.outside })],
    ],
  },
  {
    name: 'diff_stable_ids',
    label: 'the TypeScript head against its base',
    valid: () => ({ project_root: ts, baseline_root: FX.typescriptBase }),
    check: (a) => {
      expect(a.summary.removed).toBeGreaterThanOrEqual(1);
      expect(a.summary.unchanged).toBeGreaterThanOrEqual(1);
    },
    missing: 'baseline_root',
    wrongType: ['baseline_root', false],
    outside: [
      ['project_root', (c) => ({ project_root: c.outside, baseline_root: FX.typescriptBase })],
      ['baseline_root', (c) => ({ project_root: ts, baseline_root: c.outside })],
    ],
  },
  {
    name: 'analyze_dependencies',
    label: 'the Maven project and its advisory snapshot',
    valid: () => ({ project_root: java }),
    check: (a) => {
      expect(a.dependenciesTotal).toBe(1);
      expect(a.matches).toHaveLength(1);
      expect(a.matches[0]).toMatchObject({ name: 'org.example.e2e:parsekit', version: '1.2.0' });
      expect(a.matches[0].advisory.id).toBe('TEST-E2E-MVN-0001');
    },
    missing: 'project_root',
    wrongType: ['include_dev', 'yes'],
    outside: [
      ['project_root', (c) => ({ project_root: c.outside })],
      ['advisory_db', (c) => ({ project_root: java, advisory_db: c.outside })],
      ['advisory_dbs.npm', (c) => ({ project_root: ts, advisory_dbs: { npm: c.outside } })],
      ['baseline_root', (c) => ({ project_root: java, baseline_root: c.outside })],
      [
        'resolved[0].path',
        (c) => ({ project_root: java, resolved: [{ path: `${c.outside}/tree.txt`, kind: 'maven-dependency-tree' }] }),
      ],
    ],
  },
  {
    name: 'refresh',
    label: 'one project',
    valid: () => ({ project_root: ts }),
    check: (a) => {
      expect(a.projectRoot).toBe(ts);
      expect(a.entriesRemoved).toBeTypeOf('number');
    },
    missing: null,
    wrongType: ['project_root', 3],
    outside: [['project_root', (c) => ({ project_root: c.outside })]],
    stateful: true,
  },
];
