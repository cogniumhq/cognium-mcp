/**
 * Formatter and language cases added in cognium-dev 4.25.0, ported to
 * `cognium` 5.0.0 with that release's CLI changes.
 */
import { describe, test, expect } from 'vitest';
import { REACT_BLOCKS_JAVASCRIPT_URL_NOTE, REACT_BLOCKS_JAVASCRIPT_URL_TAG } from 'circle-ir';
import { formatJSON, applyTagSeverityDowngrade, flowVulnerability, type ScanResult } from '../src/engine/formatters.js';
import { detectLanguage, SUPPORTED_SCAN_LANGUAGES } from '../src/engine/engine.js';

function makeResult(file: string, vulns: ScanResult['vulnerabilities']): ScanResult {
  return { file, vulnerabilities: vulns };
}

const deadCodeVuln: ScanResult['vulnerabilities'][number] = {
  type: 'dead-code', severity: 'low', message: 'Unreachable code', line: 42, category: 'reliability',
};

describe('taint findings name their source and steps', () => {
  test('a taint finding names its source as a field; the message is unchanged', () => {
    const v = flowVulnerability({ sink_type: 'sql_injection', source_line: 5, sink_line: 20 }, 'src/Foo.java');
    expect(v.source).toEqual({ file: 'src/Foo.java', line: 5 });
    expect(v.message).toBe('sql_injection vulnerability: tainted data flows from line 5 to line 20');
    expect(v.cwe).toBe('CWE-89');
    const parsed = JSON.parse(formatJSON([makeResult('src/Foo.java', [v])]));
    expect(parsed.results[0].vulnerabilities[0].source).toEqual({ file: 'src/Foo.java', line: 5 });
  });

  test('a finding mirrored from a cross-file path names the file its source is in', () => {
    const v = flowVulnerability({ sink_type: 'open_redirect', source_line: 6, source_file: 'main.go', sink_line: 6 }, 'redirect.go');
    expect(v.source).toEqual({ file: 'main.go', line: 6 });
  });

  test('a taint finding carries the steps its flow lists, in JSON', () => {
    const v = flowVulnerability({
      sink_type: 'ssrf', source_line: 16, source_file: 'views.py', sink_line: 5,
      steps: [
        { file: 'views.py', line: 17, note: '`data` holds the tainted value' },
        { file: 'views.py', line: 21, note: 'Passed to `probe_ok`' },
      ],
    }, 'checks.py');
    expect(v.steps?.map(s => s.line)).toEqual([17, 21]);
    const parsed = JSON.parse(formatJSON([makeResult('checks.py', [v])]));
    expect(parsed.results[0].vulnerabilities[0].steps.map((s: { line: number }) => s.line)).toEqual([17, 21]);
    expect(flowVulnerability({ sink_type: 'ssrf', source_line: 4, sink_line: 5 }, 'a.py').steps).toBeUndefined();
  });

  test('a template-engine finding is reported with CWE-1336', () => {
    const v = flowVulnerability({ sink_type: 'template_injection', source_line: 9, sink_line: 10 }, 'main.go');
    expect(v.cwe).toBe('CWE-1336');
    expect(v.severity).toBe('critical');
    expect(flowVulnerability({ sink_type: 'code_injection', source_line: 9, sink_line: 10 }, 'main.go').cwe).toBe('CWE-94');
  });

  test('a finding that is not a taint flow has no source field', () => {
    const parsed = JSON.parse(formatJSON([makeResult('src/Foo.java', [deadCodeVuln])]));
    expect(parsed.results[0].vulnerabilities[0].source).toBeUndefined();
  });

  test('the summary counts files skipped for want of an analyser, by extension', () => {
    const none = JSON.parse(formatJSON([makeResult('src/Foo.java', [])]));
    expect(none.summary.unsupportedFiles).toBe(0);
    expect(none.summary.unsupportedFilesByExtension).toEqual({});
    const some = JSON.parse(formatJSON([makeResult('src/Foo.java', [])], {
      taintPaths: [], crossFileCalls: [], unsupportedFiles: { '.md': 2, '.svelte': 1 },
    }));
    expect(some.summary.unsupportedFiles).toBe(3);
    expect(some.summary.unsupportedFilesByExtension).toEqual({ '.md': 2, '.svelte': 1 });
  });
});

describe('React 19 JSX href', () => {
  test('a JSX href that React 19 guards is reported at low, with a note', () => {
    expect(applyTagSeverityDowngrade('high', [REACT_BLOCKS_JAVASCRIPT_URL_TAG])).toBe('low');
    const v = flowVulnerability({ sink_type: 'xss', source_line: 2, sink_line: 3, tags: [REACT_BLOCKS_JAVASCRIPT_URL_TAG] }, 'Next.jsx');
    expect(v.severity).toBe('low');
    expect(v.message).toContain(REACT_BLOCKS_JAVASCRIPT_URL_NOTE);
    expect(flowVulnerability({ sink_type: 'xss', source_line: 2, sink_line: 3 }, 'Next.jsx').severity).toBe('high');
  });
});

describe('Vue', () => {
  test('detects Vue single-file components and accepts --language vue', () => {
    expect(detectLanguage('Banner.vue')).toBe('vue');
    expect(SUPPORTED_SCAN_LANGUAGES).toContain('vue');
  });
});
