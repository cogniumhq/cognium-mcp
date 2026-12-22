/**
 * The loader: what it accepts, what it refuses, and the promise that the
 * server comes up either way.
 */

import { describe, it, expect } from 'vitest';
import {
  loadModules,
  moduleSpecifiers,
  checkCircleIrRange,
  majorMinor,
  isToolModule,
  checkModuleSpecifier,
  circleIrVersion,
  DEFAULT_MODULE_SPECIFIERS,
  ENV_MODULES,
} from '../src/modules.js';
import { fakeModule } from './fixtures/fake-module.js';

const notFound = (specifier: string): Promise<unknown> => {
  const err = new Error(`Cannot find package '${specifier}'`) as Error & { code: string };
  err.code = 'ERR_MODULE_NOT_FOUND';
  return Promise.reject(err);
};

describe('majorMinor', () => {
  it.each([
    ['4.9.29', '4.9'],
    ['4.9', '4.9'],
    ['10.0.0-rc.1', '10.0'],
    ['nonsense', null],
    ['', null],
    ['4', null],
  ])('reads %s as %s', (input, expected) => {
    expect(majorMinor(input)).toBe(expected);
  });
});

describe('checkCircleIrRange', () => {
  it('accepts the same minor', () => {
    expect(checkCircleIrRange('4.9', '4.9.29')).toEqual({ ok: true });
  });

  it('accepts a patch-level difference, which is the pin gate\'s job and not the loader\'s', () => {
    // Two patch releases of the same minor are compatible by the published
    // contract, so this check passes them on purpose. Catching a pin that
    // drifted is the release-time pin check's job, not the loader's.
    expect(checkCircleIrRange('4.9.27', '4.9.29')).toEqual({ ok: true });
  });

  it('refuses a different minor, naming both versions', () => {
    const result = checkCircleIrRange('4.8', '4.9.29');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).toContain('4.8');
      expect(result.reason).toContain('4.9.29');
    }
  });

  it('refuses a different major', () => {
    expect(checkCircleIrRange('5.0', '4.9.29').ok).toBe(false);
  });

  it('refuses an unreadable declared range rather than assuming it is fine', () => {
    expect(checkCircleIrRange('latest', '4.9.29').ok).toBe(false);
    expect(checkCircleIrRange('4.9', 'unknown').ok).toBe(false);
  });
});

describe('moduleSpecifiers', () => {
  it('defaults to the one documented specifier', () => {
    expect(moduleSpecifiers({})).toEqual(DEFAULT_MODULE_SPECIFIERS);
  });

  it.each([['none'], [''], ['   ']])('loads nothing when the override is %o', (value) => {
    expect(moduleSpecifiers({ [ENV_MODULES]: value })).toEqual([]);
  });

  it('takes a comma-separated override', () => {
    expect(moduleSpecifiers({ [ENV_MODULES]: 'a/mcp, b/mcp ' })).toEqual(['a/mcp', 'b/mcp']);
  });
});

describe('isToolModule', () => {
  it('accepts a well-formed module', () => {
    expect(isToolModule(fakeModule())).toBe(true);
  });

  it.each([
    ['null', null],
    ['a string', 'circle-ir-ai/mcp'],
    ['an object with no register', { id: 'x', version: '1', licence: 'MIT', circleIrRange: '4.9' }],
    ['an object missing circleIrRange', { id: 'x', version: '1', licence: 'MIT', register: () => {} }],
  ])('rejects %s', (_label, value) => {
    expect(isToolModule(value)).toBe(false);
  });
});

describe('loadModules', () => {
  it('loads a module whose declared range matches the installed engine', async () => {
    const result = await loadModules({
      specifiers: ['fixture/mcp'],
      installedCircleIr: '4.9.29',
      importer: () => Promise.resolve({ default: fakeModule({ circleIrRange: '4.9' }) }),
    });
    expect(result.modules).toHaveLength(1);
    expect(result.modules[0]?.id).toBe('fixture/mcp');
    expect(result.refusals).toEqual([]);
  });

  it.each([['default'], ['toolModule'], ['module']])(
    'accepts the module on the %s export',
    async (key) => {
      const result = await loadModules({
        specifiers: ['fixture/mcp'],
        installedCircleIr: '4.9.29',
        importer: () => Promise.resolve({ [key]: fakeModule() }),
      });
      expect(result.modules).toHaveLength(1);
    },
  );

  it('treats "not installed" as the ordinary floor case, not a refusal', async () => {
    const result = await loadModules({
      specifiers: ['circle-ir-ai/mcp'],
      installedCircleIr: '4.9.29',
      importer: notFound,
    });
    expect(result.modules).toEqual([]);
    expect(result.refusals).toEqual([]);
  });

  it('refuses a module built against another circle-ir minor, with one clear line', async () => {
    const result = await loadModules({
      specifiers: ['fixture/mcp'],
      installedCircleIr: '4.9.29',
      importer: () => Promise.resolve({ default: fakeModule({ circleIrRange: '4.8' }) }),
    });
    expect(result.modules).toEqual([]);
    expect(result.refusals).toHaveLength(1);
    expect(result.refusals[0]?.reason).toContain('built against circle-ir 4.8');
    expect(result.refusals[0]?.reason).toContain('4.9.29 is installed');
  });

  it('refuses something that is not a tool module', async () => {
    const result = await loadModules({
      specifiers: ['fixture/mcp'],
      installedCircleIr: '4.9.29',
      importer: () => Promise.resolve({ hello: 'world' }),
    });
    expect(result.modules).toEqual([]);
    expect(result.refusals[0]?.reason).toBe('does not export a tool module');
  });

  it('refuses a module that throws on import, rather than propagating', async () => {
    const result = await loadModules({
      specifiers: ['fixture/mcp'],
      installedCircleIr: '4.9.29',
      importer: () => Promise.reject(new Error('boom')),
    });
    expect(result.modules).toEqual([]);
    expect(result.refusals[0]?.reason).toContain('boom');
  });

  it('keeps the good module when a second one is refused', async () => {
    const result = await loadModules({
      specifiers: ['good/mcp', 'bad/mcp'],
      installedCircleIr: '4.9.29',
      importer: (s) =>
        Promise.resolve({
          default: fakeModule({ id: s, circleIrRange: s === 'good/mcp' ? '4.9' : '3.0' }),
        }),
    });
    expect(result.modules.map((m) => m.id)).toEqual(['good/mcp']);
    expect(result.refusals.map((r) => r.specifier)).toEqual(['bad/mcp']);
  });

  it('loads nothing, and refuses nothing, when there are no specifiers', async () => {
    const result = await loadModules({ specifiers: [], installedCircleIr: '4.9.29' });
    expect(result).toEqual({ modules: [], refusals: [] });
  });
});

describe('checkModuleSpecifier (issue #96)', () => {
  it.each([
    ['circle-ir-ai/mcp'],
    ['circle-ir-ai'],
    ['@cognium/pro'],
    ['@cognium/pro/mcp'],
    ['@cognium/pro/dist/mcp.js'],
    ['pkg.name_with-chars~1/Sub/Path'],
  ])('accepts the bare package specifier %o', (specifier) => {
    expect(checkModuleSpecifier(specifier)).toBeNull();
  });

  it.each([
    ['file:///tmp/evil.mjs', 'is a URL'],
    ['file:evil.mjs', 'is a URL'],
    ['data:text/javascript,process.exit(1)', 'is a URL'],
    ['http://example.invalid/evil.mjs', 'is a URL'],
    ['https://example.invalid/evil.mjs', 'is a URL'],
    ['node:child_process', 'is a URL'],
    ['C:\\evil\\mod.mjs', 'is a URL'],
    ['/tmp/evil.mjs', 'is a path'],
    ['./evil.mjs', 'is a path'],
    ['../evil.mjs', 'is a path'],
    ['.hidden', 'is a path'],
    ['\\\\host\\share\\evil.mjs', 'is a path'],
    ['pkg\\evil', 'is a path'],
    ['pkg/../../evil', '`..` segment'],
    ['@scope/pkg/./mcp', '`..` segment'],
    ['pkg /mcp', 'whitespace'],
    ['pkg\tmcp', 'whitespace'],
    ['pkg\nmcp', 'whitespace'],
    ['Pkg/mcp', 'not an npm package name'],
    ['_pkg', 'not an npm package name'],
    ['@scope', 'not an npm package name'],
    ['@/pkg', 'not an npm package name'],
    ['pkg//mcp', 'not an npm package name'],
    ['pkg/mcp/', 'not an npm package name'],
    ['pkg?x=1', 'not an npm package name'],
    ['pkg#x', 'not an npm package name'],
    ['a'.repeat(215), 'not an npm package name'],
    ['child_process', 'Node built-in'],
    ['fs/promises', 'Node built-in'],
  ])('refuses %o', (specifier, why) => {
    expect(checkModuleSpecifier(specifier)).toContain(why);
  });
});

describe('loadModules refuses a specifier that is not a bare package name', () => {
  const REFUSED = [
    'file:///tmp/evil.mjs',
    'data:text/javascript,export default 1',
    'http://example.invalid/evil.mjs',
    'https://example.invalid/evil.mjs',
    'node:fs',
    '/tmp/evil.mjs',
    './evil.mjs',
    '../evil.mjs',
    'pkg/../evil',
    'pkg /mcp',
  ];

  it.each(REFUSED.map((s) => [s]))('refuses %o without importing it, naming it in the reason', async (specifier) => {
    const tried: string[] = [];
    const result = await loadModules({
      specifiers: [specifier],
      installedCircleIr: '4.9.29',
      importer: (s) => {
        tried.push(s);
        return Promise.resolve({ default: fakeModule() });
      },
    });
    expect(tried).toEqual([]);
    expect(result.modules).toEqual([]);
    expect(result.refusals).toHaveLength(1);
    expect(result.refusals[0]?.specifier).toBe(specifier);
    expect(result.refusals[0]?.reason).toContain(JSON.stringify(specifier));
    expect(result.refusals[0]?.reason).toContain('only a bare npm package specifier');
  });

  it('keeps one line when the refused specifier carries a newline', async () => {
    const result = await loadModules({
      specifiers: ['evil\nsecond line'],
      installedCircleIr: '4.9.29',
      importer: () => Promise.resolve({ default: fakeModule() }),
    });
    expect(result.refusals[0]?.reason).not.toContain('\n');
  });

  it('cuts a very long refused specifier short in the reason', async () => {
    const result = await loadModules({
      specifiers: [`/${'x'.repeat(500)}`],
      installedCircleIr: '4.9.29',
      importer: () => Promise.resolve({ default: fakeModule() }),
    });
    expect(result.refusals[0]?.reason.length).toBeLessThan(300);
  });

  it('still loads scoped and unscoped names through the importer, next to a refused one', async () => {
    const tried: string[] = [];
    const result = await loadModules({
      specifiers: ['plain/mcp', 'file:///tmp/evil.mjs', '@scope/pkg/mcp', '@scope/pkg'],
      installedCircleIr: '4.9.29',
      importer: (s) => {
        tried.push(s);
        return Promise.resolve({ default: fakeModule({ id: s }) });
      },
    });
    expect(tried).toEqual(['plain/mcp', '@scope/pkg/mcp', '@scope/pkg']);
    expect(result.modules.map((m) => m.id)).toEqual(['plain/mcp', '@scope/pkg/mcp', '@scope/pkg']);
    expect(result.refusals.map((r) => r.specifier)).toEqual(['file:///tmp/evil.mjs']);
  });

  it('refuses a bad value in the environment override too', async () => {
    const specifiers = moduleSpecifiers({ [ENV_MODULES]: 'good/mcp, file:///tmp/evil.mjs' });
    const result = await loadModules({
      specifiers,
      installedCircleIr: '4.9.29',
      importer: (s) => Promise.resolve({ default: fakeModule({ id: s }) }),
    });
    expect(result.modules.map((m) => m.id)).toEqual(['good/mcp']);
    expect(result.refusals.map((r) => r.specifier)).toEqual(['file:///tmp/evil.mjs']);
  });
});

describe('circleIrVersion', () => {
  it('reads the installed engine version from its own manifest', () => {
    expect(circleIrVersion()).toMatch(/^\d+\.\d+\.\d+/);
  });
});
