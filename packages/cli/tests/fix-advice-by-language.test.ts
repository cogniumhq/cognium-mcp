import { describe, test, expect } from 'vitest';
import { fixAdvice, fixEcosystemOf, formatResults, type CrossFileData, type ScanResult } from '../src/engine/formatters.js';

/**
 * #89: the generic fix text names the finding's own ecosystem's APIs, so a
 * JavaScript `command_injection` finding is not told to use Runtime.exec() or
 * ProcessBuilder. A language with no specific text gets neutral wording.
 */

const JAVA_APIS = /Runtime\.exec|ProcessBuilder|PreparedStatement|SecureRandom|Java serialization|setFeature/;

const commandInjection = (file: string): ScanResult => ({
  file,
  vulnerabilities: [{
    type: 'command_injection', severity: 'critical', line: 6, cwe: 'CWE-78', category: 'security',
    message: 'command_injection vulnerability: tainted data flows from line 5 to line 6',
  }],
});

const fixLine = (out: string): string => {
  const line = out.split('\n').find(l => l.includes('→ Fix:'));
  expect(line).toBeDefined();
  return line!;
};

describe('command_injection fix text follows the finding\'s language', () => {
  test('JavaScript: execFile/spawn with an argument array and no shell', () => {
    const line = fixLine(formatResults([commandInjection('src/convert.js')]));
    expect(line).toContain('execFile');
    expect(line).toContain('spawn');
    expect(line).not.toMatch(JAVA_APIS);
  });

  test('TypeScript gets the JavaScript text', () => {
    expect(fixAdvice('command_injection', 'src/convert.ts')).toBe(fixAdvice('command_injection', 'src/convert.js'));
  });

  test('Python: subprocess.run with a list and shell=False', () => {
    const line = fixLine(formatResults([commandInjection('app/convert.py')]));
    expect(line).toContain('subprocess.run([...])');
    expect(line).toContain('shell=False');
    expect(line).not.toMatch(JAVA_APIS);
  });

  test('Java keeps ProcessBuilder', () => {
    const line = fixLine(formatResults([commandInjection('src/main/java/Convert.java')]));
    expect(line).toContain('ProcessBuilder');
  });

  test('Go: exec.Command with separate arguments', () => {
    const line = fixLine(formatResults([commandInjection('cmd/convert.go')]));
    expect(line).toContain('exec.Command');
    expect(line).not.toMatch(JAVA_APIS);
  });

  test('a language with no specific text gets neutral wording', () => {
    for (const file of ['src/Convert.cs', 'src/convert.rs', 'scripts/convert.sh', 'convert']) {
      const line = fixLine(formatResults([commandInjection(file)]));
      expect(line).toContain('without a shell');
      expect(line).not.toMatch(JAVA_APIS);
      expect(line).not.toMatch(/execFile|subprocess|exec\.Command/);
    }
  });

  test('a finding\'s own fix still takes precedence', () => {
    const r = commandInjection('src/convert.js');
    r.vulnerabilities[0]!.fix = 'Instance-specific fix';
    expect(fixLine(formatResults([r]))).toContain('Instance-specific fix');
  });

  test('a cross-file path uses the sink file\'s language', () => {
    const cross: CrossFileData = {
      taintPaths: [{
        id: 'tp-1',
        source: { file: 'src/routes.js', line: 3, type: 'http_param', code: '' },
        sink: { file: 'src/convert.js', line: 6, type: 'command_injection', cwe: 'CWE-78', code: '' },
        hops: [],
        sanitizers_in_path: [],
        path_exists: true,
        confidence: 0.9,
      }],
      crossFileCalls: [],
    } as unknown as CrossFileData;
    const line = fixLine(formatResults([], false, cross));
    expect(line).toContain('execFile');
    expect(line).not.toMatch(JAVA_APIS);
  });
});

describe('other sink types that named Java APIs', () => {
  const types = ['sql_injection', 'xxe', 'deserialization', 'weak_random'];

  test.each(types)('%s: JavaScript, Python, Go and unknown files never get Java APIs', (type) => {
    for (const file of ['a.js', 'a.py', 'a.go', 'a.cs', undefined]) {
      expect(fixAdvice(type, file)).toBeDefined();
      expect(fixAdvice(type, file)).not.toMatch(JAVA_APIS);
    }
  });

  test.each(types)('%s: Java keeps its Java-specific text', (type) => {
    expect(fixAdvice(type, 'A.java')).toMatch(JAVA_APIS);
  });

  test('ecosystem-specific APIs', () => {
    expect(fixAdvice('weak_random', 'a.js')).toContain('crypto.randomBytes()');
    expect(fixAdvice('weak_random', 'a.py')).toContain('secrets');
    expect(fixAdvice('weak_random', 'a.go')).toContain('crypto/rand');
    expect(fixAdvice('deserialization', 'a.py')).toContain('yaml.safe_load()');
    expect(fixAdvice('xxe', 'a.py')).toContain('defusedxml');
    expect(fixAdvice('sql_injection', 'a.py')).toContain('cursor.execute(sql, params)');
  });

  test('a type without ecosystem text is unchanged', () => {
    expect(fixAdvice('path_traversal', 'a.js')).toBe(fixAdvice('path_traversal', 'A.java'));
  });
});

describe('fixEcosystemOf', () => {
  test('maps extensions, case-insensitively', () => {
    expect(fixEcosystemOf('A.JAVA')).toBe('java');
    expect(fixEcosystemOf('x.mjs')).toBe('javascript');
    expect(fixEcosystemOf('x.tsx')).toBe('javascript');
    expect(fixEcosystemOf('x.py')).toBe('python');
    expect(fixEcosystemOf('x.go')).toBe('go');
    expect(fixEcosystemOf('x.rb')).toBeUndefined();
    expect(fixEcosystemOf(undefined)).toBeUndefined();
  });
});
