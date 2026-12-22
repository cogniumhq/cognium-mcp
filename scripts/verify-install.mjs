#!/usr/bin/env node
/**
 * Install the server the way a user does and check what it serves.
 *
 *   node scripts/verify-install.mjs <spec> [--same-tools-as <spec>]
 *
 * A spec is anything `npm install` accepts: a tarball path from `npm pack`,
 * or `@cognium/mcp-server@0.2.0`. Each spec is installed into its own empty
 * directory, with no optional tool module, and its binary is asked for
 * `tools/list` over stdio.
 *
 * With `--same-tools-as`, the two tool lists are compared. The tool list and
 * its schemas are this package's API, so against the baseline:
 *
 *   - a tool that is gone or renamed fails;
 *   - a tool whose output schema was removed fails;
 *   - a change inside an input or output schema is classified by
 *     `schemaChanges`, following C4 §7 rule 8 (output schemas are open
 *     objects, so additive fields stay minors):
 *       minor (passes, reported): a new property in an output schema that is
 *         not `required`; a new optional property in an input schema; an
 *         `enum` that gains values, in an output schema only;
 *       breaking (fails): a property removed, renamed (removed + added) or
 *         with a changed type; a new `required` entry in either schema (and
 *         a `required` entry dropped from an output schema); a narrowed
 *         `enum`, or any `enum` change in an input schema;
 *         `additionalProperties` turned to `false`;
 *       nested objects and array `items` are walked; any other keyword that
 *         differs, or a shape the walker does not know, stays breaking, so
 *         the check fails closed. A changed `description` or `title` inside a
 *         schema is a patch and passes;
 *   - a new tool is reported and passes (a minor);
 *   - a tool that had no output schema and now declares one is reported and
 *     passes (a minor). It adds a field: the text result is unchanged, and a
 *     client that ignores `outputSchema` sees no difference. Once declared,
 *     that schema is API like any other, so a later change to it fails;
 *   - a changed title or description passes (a patch);
 *   - a schema that says the same thing in another JSON Schema dialect —
 *     only `$schema` and the order of keys differ — is reported and passes.
 *     What a caller may send has not changed; the changelog still has to
 *     say so, because a validator that only knows the old dialect will
 *     refuse to compile the new one.
 *
 * **Exit codes are distinct on purpose.** `release-check.mjs` grants a new
 * major one exemption — a tool list that breaks deliberately — and it may
 * grant it only for a tool list that actually broke. While every failure here
 * exited 1, an install that could not resolve a dependency was reported as a
 * broken tool list, and on a major release it was *excused* as one. A publish
 * gate that passes because the thing it checks never ran is worse than no
 * gate. So:
 *
 *   0  the candidate is fine (and matches the baseline, when one is given)
 *   1  THE TOOL LIST BREAKS — the only failure a new major may excuse
 *   2  usage
 *   3  a spec did not install (pack or `npm install` failed, registry, ETARGET)
 *   4  a spec installed but did not serve, or served no tools
 */

import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const BIN = 'mcp-server-cognium-dev';

/** See the header: a caller branches on these, so they are part of the contract. */
export const EXIT = { ok: 0, toolListBreaks: 1, usage: 2, didNotInstall: 3, didNotServe: 4 };

/** A spec that could not be installed. Never a statement about its tools. */
export class InstallError extends Error {
  constructor(spec, cause) {
    super(`${spec}: did not install — ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = 'InstallError';
    this.spec = spec;
    this.exitCode = EXIT.didNotInstall;
  }
}

/** A spec that installed but would not answer. Also not a statement about its tools. */
export class ServeError extends Error {
  constructor(spec, cause) {
    super(`${spec}: installed but did not serve — ${cause instanceof Error ? cause.message : String(cause)}`);
    this.name = 'ServeError';
    this.spec = spec;
    this.exitCode = EXIT.didNotServe;
  }
}

/** Install `spec` into a fresh directory; return the directory. */
function install(spec) {
  const dir = mkdtempSync(join(tmpdir(), 'verify-install-'));
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: 'verify-install', private: true }));
  const target = existsSync(spec) ? resolve(spec) : spec;
  // A real install even when an outer `npm publish --dry-run` started this.
  const env = { ...process.env };
  delete env.npm_config_dry_run;
  try {
    execFileSync('npm', ['install', '--no-audit', '--no-fund', '--loglevel=error', target], {
      cwd: dir,
      stdio: 'inherit',
      env,
    });
  } catch (err) {
    rmSync(dir, { recursive: true, force: true });
    throw new InstallError(spec, err);
  }
  return dir;
}

/** Ask the installed binary for its identity and tool list over stdio. */
function serve(dir) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(join(dir, 'node_modules', '.bin', BIN), [], {
      cwd: dir,
      // No licence file from this machine, and no optional module: the floor.
      env: { ...process.env, COGNIUM_CONFIG_DIR: join(dir, 'no-config'), COGNIUM_MCP_MODULES: 'none' },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`the server did not answer in time.\n${stderr}`));
    }, 60_000);

    child.stderr.on('data', (chunk) => (stderr += chunk));
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      // A message can arrive over several chunks (tools/list is past the 64 KiB
      // pipe buffer once every tool has an outputSchema): parse only the lines
      // that are complete, i.e. followed by a newline.
      const complete = stdout.slice(0, stdout.lastIndexOf('\n') + 1);
      const messages = complete.split('\n').filter((line) => line.trim() !== '').map((line) => JSON.parse(line));
      const init = messages.find((m) => m.id === 1);
      const list = messages.find((m) => m.id === 2);
      if (init && list) {
        clearTimeout(timer);
        child.kill();
        resolvePromise({ serverInfo: init.result.serverInfo, tools: list.result.tools, stderr });
      }
    });
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });

    const send = (message) => child.stdin.write(`${JSON.stringify(message)}\n`);
    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'verify-install', version: '0' } },
    });
    send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  });
}

/** A value with its object keys sorted at every level, so key order never counts. */
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, canonical(value[key])]),
  );
}

/** The schema's content, apart from which dialect it says it is written in. */
function withoutDialect(schema) {
  if (schema === null || typeof schema !== 'object') return schema;
  const { $schema: _dialect, ...rest } = schema;
  return rest;
}

/** Keywords that only describe a schema: a change to them is a patch. */
const ANNOTATIONS = new Set(['description', 'title', 'examples', '$comment']);

/** Keywords the walker reads itself; every other keyword must be equal. */
const WALKED = new Set(['type', 'properties', 'required', 'enum', 'items', 'additionalProperties']);

const same = (a, b) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
const isSchema = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/**
 * Classify the changes from schema `before` to schema `after` (C4 §7 rule 8).
 * `side` is `input` or `output`: what a caller may send, or what it may
 * receive. Returns `{ breaking, minor }`, each a list of `<path>: <change>`.
 * Fails closed: anything not recognised below is breaking.
 */
export function schemaChanges(before, after, side, path = '$') {
  const breaking = [];
  const minor = [];
  const walk = (b, a, at) => {
    if (same(b, a)) return;
    if (!isSchema(b) || !isSchema(a)) {
      // `true` / `false` schemas, or a schema replaced by a non-schema.
      breaking.push(`${at}: changed`);
      return;
    }
    const keys = new Set([...Object.keys(b), ...Object.keys(a)]);
    for (const key of keys) {
      if (ANNOTATIONS.has(key) || WALKED.has(key) || key === '$schema') continue;
      if (!same(b[key], a[key])) breaking.push(`${at}: \`${key}\` changed`);
    }
    if (!same(b.type, a.type)) breaking.push(`${at}: type changed`);

    // required
    const reqB = new Set(Array.isArray(b.required) ? b.required : []);
    const reqA = new Set(Array.isArray(a.required) ? a.required : []);
    if ((b.required !== undefined && !Array.isArray(b.required)) || (a.required !== undefined && !Array.isArray(a.required))) {
      breaking.push(`${at}: \`required\` is not a list`);
    }
    for (const k of reqA) if (!reqB.has(k)) breaking.push(`${at}: "${k}" is newly required`);
    for (const k of reqB) {
      if (reqA.has(k)) continue;
      // An input that is no longer required still accepts every old call; an
      // output field that is no longer required may now be missing.
      if (side === 'output') breaking.push(`${at}: "${k}" is no longer required`);
      else minor.push(`${at}: "${k}" is now optional`);
    }

    // properties
    const propsB = b.properties ?? {};
    const propsA = a.properties ?? {};
    if (!isSchema(propsB) || !isSchema(propsA)) {
      breaking.push(`${at}: \`properties\` is not an object`);
    } else {
      for (const k of Object.keys(propsB)) {
        if (!(k in propsA)) breaking.push(`${at}.${k}: removed`);
        else walk(propsB[k], propsA[k], `${at}.${k}`);
      }
      for (const k of Object.keys(propsA)) {
        if (k in propsB) continue;
        // A new required property is already reported as breaking above.
        if (!reqA.has(k)) minor.push(`${at}.${k}: added (optional)`);
      }
    }

    // enum
    if (!same(b.enum, a.enum)) {
      if (!Array.isArray(b.enum) || !Array.isArray(a.enum)) breaking.push(`${at}: \`enum\` added or removed`);
      else {
        const was = b.enum.map((v) => JSON.stringify(v));
        const now = new Set(a.enum.map((v) => JSON.stringify(v)));
        const narrowed = was.filter((v) => !now.has(v));
        if (narrowed.length > 0) breaking.push(`${at}: enum lost ${narrowed.join(', ')}`);
        else if (side === 'output') minor.push(`${at}: enum gained values`);
        else breaking.push(`${at}: enum changed in an input`);
      }
    }

    // items
    if (!same(b.items, a.items)) {
      if (isSchema(b.items) && isSchema(a.items)) walk(b.items, a.items, `${at}[]`);
      else breaking.push(`${at}: \`items\` changed`);
    }

    // additionalProperties
    if (!same(b.additionalProperties, a.additionalProperties)) {
      if (a.additionalProperties === false) breaking.push(`${at}: additionalProperties set to false`);
      else if (isSchema(b.additionalProperties) && isSchema(a.additionalProperties)) {
        walk(b.additionalProperties, a.additionalProperties, `${at}{}`);
      } else breaking.push(`${at}: \`additionalProperties\` changed`);
    }
  };
  walk(withoutDialect(before), withoutDialect(after), path);
  return { breaking, minor };
}

/**
 * Compare a tool list against a baseline.
 * Returns { breaking, additions, declared, dialects, minors }: `additions`
 * are new tools, `declared` are existing tools that now declare a first
 * outputSchema, `minors` are additive schema changes (`schemaChanges`).
 */
export function compareTools(baseline, candidate) {
  const breaking = [];
  const declared = [];
  const dialects = [];
  const minors = [];
  const byName = new Map(candidate.map((tool) => [tool.name, tool]));
  for (const before of baseline) {
    const after = byName.get(before.name);
    if (!after) {
      breaking.push(`tool "${before.name}" is gone (removed or renamed)`);
      continue;
    }
    for (const key of ['inputSchema', 'outputSchema']) {
      const a = JSON.stringify(canonical(before[key]));
      const b = JSON.stringify(canonical(after[key]));
      if (a === b) continue;
      if (key === 'outputSchema' && before[key] === undefined) {
        // Absent → present adds a field (a minor). Present → absent falls
        // through and is breaking, like any other change to a declared schema.
        declared.push(before.name);
        continue;
      }
      const sameContent =
        JSON.stringify(canonical(withoutDialect(before[key]))) === JSON.stringify(canonical(withoutDialect(after[key])));
      if (sameContent) {
        dialects.push(`tool "${before.name}" ${key}: ${before[key]?.$schema ?? 'none'} → ${after[key]?.$schema ?? 'none'}`);
        continue;
      }
      if (before[key] !== undefined && after[key] === undefined) {
        breaking.push(`tool "${before.name}" has a different ${key}: removed`);
        continue;
      }
      const changes = schemaChanges(before[key], after[key], key === 'inputSchema' ? 'input' : 'output');
      for (const c of changes.breaking) breaking.push(`tool "${before.name}" has a different ${key}: ${c}`);
      for (const c of changes.minor) minors.push(`tool "${before.name}" ${key}: ${c}`);
    }
  }
  const known = new Set(baseline.map((tool) => tool.name));
  const additions = candidate.filter((tool) => !known.has(tool.name)).map((tool) => tool.name);
  return { breaking, additions, declared, dialects, minors };
}

async function inspect(spec) {
  const dir = install(spec);
  try {
    let served;
    try {
      served = await serve(dir);
    } catch (err) {
      throw new ServeError(spec, err);
    }
    if (served.tools.length === 0) throw new ServeError(spec, new Error('serves no tools'));
    console.log(`${spec}: ${served.serverInfo.name}@${served.serverInfo.version} serves ${served.tools.length} tools`);
    return served;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function main(argv) {
  const spec = argv[0];
  const flag = argv.indexOf('--same-tools-as');
  const baselineSpec = flag === -1 ? undefined : argv[flag + 1];
  if (!spec || (flag !== -1 && !baselineSpec)) {
    console.error('usage: node scripts/verify-install.mjs <spec> [--same-tools-as <spec>]');
    return EXIT.usage;
  }

  const candidate = await inspect(spec);
  if (!baselineSpec) return EXIT.ok;

  const baseline = await inspect(baselineSpec);
  const { breaking, additions, declared, dialects, minors } = compareTools(baseline.tools, candidate.tools);
  for (const name of additions) console.log(`new tool (a minor): ${name}`);
  for (const change of minors) console.log(`additive schema change (a minor): ${change}`);
  for (const name of declared) console.log(`now declares an outputSchema (a minor): ${name}`);
  if (dialects.length > 0) {
    console.log(`same schemas, another JSON Schema dialect (${dialects.length} of them) — say so in the changelog:`);
    console.log(`  e.g. ${dialects[0]}`);
  }
  if (breaking.length > 0) {
    for (const problem of breaking) console.error(`breaking (a major): ${problem}`);
    return EXIT.toolListBreaks;
  }
  const identical = JSON.stringify(baseline.tools) === JSON.stringify(candidate.tools);
  console.log(identical ? 'tools/list is identical to the baseline' : 'tools/list is compatible with the baseline');
  return EXIT.ok;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main(process.argv.slice(2)).then(
    (code) => process.exit(code),
    (err) => {
      console.error(err instanceof Error ? err.message : String(err));
      // An install or serve failure keeps its own code, so a caller cannot
      // mistake it for a statement about the tool list.
      process.exit(err?.exitCode ?? EXIT.didNotServe);
    },
  );
}
