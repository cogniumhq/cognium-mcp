import { test } from 'node:test';
import assert from 'node:assert/strict';
import { compareTools, schemaChanges } from './verify-install.mjs';

const tool = (name, input = { type: 'object', properties: { path: { type: 'string' } } }, output) => ({
  name,
  description: `${name} description`,
  inputSchema: input,
  ...(output ? { outputSchema: output } : {}),
});

const baseline = [tool('scan'), tool('refresh', { type: 'object', properties: {} })];

test('an identical list is not breaking', () => {
  assert.deepEqual(compareTools(baseline, structuredClone(baseline)), { breaking: [], additions: [], declared: [], dialects: [], minors: [] });
});

test('key order alone is not a difference', () => {
  const reordered = { ...baseline[0], inputSchema: { properties: { path: { type: 'string' } }, type: 'object' } };
  assert.deepEqual(compareTools(baseline, [reordered, baseline[1]]), { breaking: [], additions: [], declared: [], dialects: [], minors: [] });
});

test('the same schema in another dialect is reported, not breaking', () => {
  const draft7 = baseline.map((t) => ({ ...t, inputSchema: { $schema: 'http://json-schema.org/draft-07/schema#', ...t.inputSchema } }));
  const y2020 = baseline.map((t) => ({ ...t, inputSchema: { ...t.inputSchema, $schema: 'https://json-schema.org/draft/2020-12/schema' } }));
  const result = compareTools(draft7, y2020);
  assert.deepEqual(result.breaking, []);
  assert.equal(result.dialects.length, 2);
  assert.match(result.dialects[0], /draft-07.*2020-12/);
});

test('a dialect change does not hide a real change next to it', () => {
  const draft7 = [{ ...baseline[0], inputSchema: { $schema: 'http://json-schema.org/draft-07/schema#', ...baseline[0].inputSchema } }];
  const changed = [
    {
      ...baseline[0],
      inputSchema: { $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object', properties: { root: { type: 'string' } } },
    },
  ];
  assert.deepEqual(compareTools(draft7, changed).breaking, ['tool "scan" has a different inputSchema: $.path: removed']);
});

test('a renamed tool is breaking, and shows up as an addition too', () => {
  const result = compareTools(baseline, [tool('scan_project'), baseline[1]]);
  assert.deepEqual(result.breaking, ['tool "scan" is gone (removed or renamed)']);
  assert.deepEqual(result.additions, ['scan_project']);
});

test('a removed tool is breaking', () => {
  assert.deepEqual(compareTools(baseline, [baseline[0]]).breaking, ['tool "refresh" is gone (removed or renamed)']);
});

test('a renamed input property is breaking (removed), and the new name alone would be a minor', () => {
  const changed = tool('scan', { type: 'object', properties: { root: { type: 'string' } } });
  const result = compareTools(baseline, [changed, baseline[1]]);
  assert.deepEqual(result.breaking, ['tool "scan" has a different inputSchema: $.path: removed']);
  assert.deepEqual(result.minors, ['tool "scan" inputSchema: $.root: added (optional)']);
});

const output = { type: 'object', properties: { provenance: { type: 'string' }, findings: { type: 'array' } }, required: ['provenance'] };
const withOutput = [tool('scan', baseline[0].inputSchema, output), baseline[1]];

test('a first output schema on an existing tool is an addition, not breaking', () => {
  assert.deepEqual(compareTools(baseline, withOutput), { breaking: [], additions: [], declared: ['scan'], dialects: [], minors: [] });
});

test('a first output schema does not hide an input schema change on the same tool', () => {
  const changed = tool('scan', { type: 'object', properties: { root: { type: 'string' } } }, output);
  const result = compareTools(baseline, [changed, baseline[1]]);
  assert.deepEqual(result.breaking, ['tool "scan" has a different inputSchema: $.path: removed']);
  assert.deepEqual(result.declared, ['scan']);
});

test('a removed output schema is breaking', () => {
  assert.deepEqual(compareTools(withOutput, baseline).breaking, ['tool "scan" has a different outputSchema: removed']);
});

test('a new required entry in an output schema is breaking', () => {
  const narrowed = { ...output, required: ['provenance', 'findings'] };
  const result = compareTools(withOutput, [tool('scan', baseline[0].inputSchema, narrowed), baseline[1]]);
  assert.deepEqual(result.breaking, ['tool "scan" has a different outputSchema: $: "findings" is newly required']);
  assert.deepEqual(result.declared, []);
});

test('a new optional output property is a minor (C4 §7 rule 8: open objects)', () => {
  const widened = { ...output, properties: { ...output.properties, note: { type: 'string' } } };
  const result = compareTools(withOutput, [tool('scan', baseline[0].inputSchema, widened), baseline[1]]);
  assert.deepEqual(result.breaking, []);
  assert.deepEqual(result.minors, ['tool "scan" outputSchema: $.note: added (optional)']);
});

test('a new required output property is breaking', () => {
  const widened = { ...output, properties: { ...output.properties, note: { type: 'string' } }, required: ['provenance', 'note'] };
  const result = compareTools(withOutput, [tool('scan', baseline[0].inputSchema, widened), baseline[1]]);
  assert.deepEqual(result.breaking, ['tool "scan" has a different outputSchema: $: "note" is newly required']);
  assert.deepEqual(result.minors, []);
});

test('an output schema in another dialect is reported, not breaking', () => {
  const y2020 = { ...output, $schema: 'https://json-schema.org/draft/2020-12/schema' };
  const result = compareTools(withOutput, [tool('scan', baseline[0].inputSchema, y2020), baseline[1]]);
  assert.deepEqual(result.breaking, []);
  assert.deepEqual(result.declared, []);
  assert.equal(result.dialects.length, 1);
});

test('a new tool that declares an output schema is a new tool, not a declared one', () => {
  const result = compareTools(baseline, [...baseline, tool('find_dead_code', undefined, output)]);
  assert.deepEqual(result, { breaking: [], additions: ['find_dead_code'], declared: [], dialects: [], minors: [] });
});

test('a new tool is an addition, not breaking', () => {
  assert.deepEqual(compareTools(baseline, [...baseline, tool('scan_changes')]), {
    breaking: [],
    additions: ['scan_changes'],
    declared: [],
    dialects: [],
    minors: [],
  });
});

test('a changed description is neither', () => {
  const reworded = { ...baseline[0], description: 'reworded' };
  assert.deepEqual(compareTools(baseline, [reworded, baseline[1]]), { breaking: [], additions: [], declared: [], dialects: [], minors: [] });
});

// ---------------------------------------------------------------------------
// schemaChanges: the classification, one class at a time (C4 §7 rule 8)

const obj = (properties, extra = {}) => ({ type: 'object', properties, ...extra });

test('minor: a new optional property in an input', () => {
  const r = schemaChanges(obj({ a: { type: 'string' } }), obj({ a: { type: 'string' }, b: { type: 'number' } }), 'input');
  assert.deepEqual(r, { breaking: [], minor: ['$.b: added (optional)'] });
});

test('breaking: a new required property in an input', () => {
  const r = schemaChanges(obj({ a: { type: 'string' } }), obj({ a: { type: 'string' }, b: { type: 'number' } }, { required: ['b'] }), 'input');
  assert.deepEqual(r.breaking, ['$: "b" is newly required']);
});

test('minor: an input that is no longer required; breaking: an output that is no longer required', () => {
  const b = obj({ a: { type: 'string' } }, { required: ['a'] });
  const a = obj({ a: { type: 'string' } });
  assert.deepEqual(schemaChanges(b, a, 'input'), { breaking: [], minor: ['$: "a" is now optional'] });
  assert.deepEqual(schemaChanges(b, a, 'output').breaking, ['$: "a" is no longer required']);
});

test('breaking: a removed property, in either schema', () => {
  for (const side of ['input', 'output']) {
    assert.deepEqual(schemaChanges(obj({ a: { type: 'string' } }), obj({}), side).breaking, ['$.a: removed']);
  }
});

test('breaking: a changed type', () => {
  assert.deepEqual(schemaChanges(obj({ a: { type: 'string' } }), obj({ a: { type: 'number' } }), 'output').breaking, ['$.a: type changed']);
});

test('minor: an output enum that gains values; breaking: a narrowed enum, or any input enum change', () => {
  const b = obj({ k: { type: 'string', enum: ['x', 'y'] } });
  const wider = obj({ k: { type: 'string', enum: ['x', 'y', 'z'] } });
  const narrower = obj({ k: { type: 'string', enum: ['x'] } });
  assert.deepEqual(schemaChanges(b, wider, 'output'), { breaking: [], minor: ['$.k: enum gained values'] });
  assert.deepEqual(schemaChanges(b, narrower, 'output').breaking, ['$.k: enum lost "y"']);
  assert.deepEqual(schemaChanges(b, wider, 'input').breaking, ['$.k: enum changed in an input']);
  assert.deepEqual(schemaChanges(b, obj({ k: { type: 'string' } }), 'output').breaking, ['$.k: `enum` added or removed']);
});

test('breaking: additionalProperties set to false where it was not', () => {
  assert.deepEqual(schemaChanges(obj({}), obj({}, { additionalProperties: false }), 'output').breaking, ['$: additionalProperties set to false']);
  assert.deepEqual(
    schemaChanges(obj({}, { additionalProperties: {} }), obj({}, { additionalProperties: false }), 'output').breaking,
    ['$: additionalProperties set to false'],
  );
});

test('recursion: nested objects and array items are walked', () => {
  const b = obj({ list: { type: 'array', items: obj({ id: { type: 'string' }, inner: obj({ x: { type: 'number' } }) }) } });
  const added = obj({ list: { type: 'array', items: obj({ id: { type: 'string' }, inner: obj({ x: { type: 'number' }, y: { type: 'number' } }), extra: { type: 'string' } }) } });
  assert.deepEqual(schemaChanges(b, added, 'output'), { breaking: [], minor: ['$.list[].inner.y: added (optional)', '$.list[].extra: added (optional)'] });
  const removed = obj({ list: { type: 'array', items: obj({ id: { type: 'number' }, inner: obj({}) }) } });
  assert.deepEqual(schemaChanges(b, removed, 'output').breaking, ['$.list[].id: type changed', '$.list[].inner.x: removed']);
  // A record's value schema (additionalProperties as a schema) is walked as well.
  const rec = (v) => ({ type: 'object', additionalProperties: v });
  assert.deepEqual(schemaChanges(rec({ type: 'number' }), rec({ type: 'string' }), 'output').breaking, ['${}: type changed']);
});

test('patch: a changed description or title inside a schema passes and is not listed', () => {
  const r = schemaChanges(obj({ a: { type: 'string', description: 'old' } }), obj({ a: { type: 'string', description: 'new', title: 'A' } }), 'input');
  assert.deepEqual(r, { breaking: [], minor: [] });
});

test('fails closed: a keyword the walker does not read, when it changes, is breaking', () => {
  for (const [b, a] of [
    [{ type: 'number', minimum: 0 }, { type: 'number', minimum: 1 }],
    [{ type: 'string', const: 'a' }, { type: 'string', const: 'b' }],
    [{ anyOf: [{ type: 'string' }] }, { anyOf: [{ type: 'string' }, { type: 'number' }] }],
    [{ type: 'string' }, { type: 'string', pattern: '^x' }],
  ]) {
    for (const side of ['input', 'output']) {
      const r = schemaChanges(obj({ a: b }), obj({ a: a }), side);
      assert.equal(r.breaking.length, 1, JSON.stringify([b, a, side]));
      assert.match(r.breaking[0], /^\$\.a: `\w+` changed$/);
    }
  }
});

test('fails closed: shapes the walker does not know are breaking', () => {
  // A boolean schema replaced, `items` as a tuple, `properties` or `required` of the wrong kind.
  assert.deepEqual(schemaChanges(obj({ a: true }), obj({ a: { type: 'string' } }), 'output').breaking, ['$.a: changed']);
  assert.deepEqual(
    schemaChanges({ type: 'array', items: [{ type: 'string' }] }, { type: 'array', items: [{ type: 'string' }, { type: 'number' }] }, 'output').breaking,
    ['$: `items` changed'],
  );
  assert.ok(schemaChanges(obj({ a: {} }), { type: 'object', properties: ['a'] }, 'output').breaking.length > 0);
  assert.ok(schemaChanges(obj({}), obj({}, { required: 'a' }), 'output').breaking.includes('$: `required` is not a list'));
  // `additionalProperties` going from a schema to `true` is not read as a widening.
  assert.deepEqual(schemaChanges(obj({}, { additionalProperties: { type: 'string' } }), obj({}, { additionalProperties: true }), 'output').breaking, [
    '$: `additionalProperties` changed',
  ]);
});

test('an identical schema has no changes', () => {
  const s = obj({ a: { type: 'array', items: obj({ b: { type: 'string', enum: ['x'] } }, { required: ['b'] }) } });
  assert.deepEqual(schemaChanges(s, structuredClone(s), 'output'), { breaking: [], minor: [] });
});
