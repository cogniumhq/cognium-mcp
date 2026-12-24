#!/usr/bin/env node
/**
 * The call runner: one batch of MCP tool calls against a source tree, in one
 * server session, from a request file to one result file. It is the entry
 * point of the image's `call` target, for hosts that run a container per
 * call with its inputs as files and collect one output file.
 *
 *   node image/mcp-call.mjs --request req.json --source tree.tar --out outdir
 *   node image/mcp-call.mjs --inputs-index /inputs/index.json --out outdir
 *
 * Inputs:
 *   --request <file>        the request, schema `mcp-call/1` (below)
 *   --source <file|dir>     the source tree: a tar archive (gzip allowed) or a directory
 *   --inputs-index <file>   instead of the two above: a JSON list of
 *                           `{index, path, ...}`; index 0 is the request, 1 the
 *                           source tree, 2… extra inputs a call names as `@input/<i>`.
 *                           Default: $MCP_CALL_INPUTS when set.
 *   --out <dir>             where `output.json` is written. Default: $MCP_CALL_OUT.
 *
 * The image's `call` target sets MCP_CALL_INPUTS=/inputs/index.json and
 * MCP_CALL_OUT=/out, the layout of a host that fetches each input to
 * /inputs/<i> with an index beside them and collects /out/output.json.
 *   --server <file>         the server's bin. Default: the built server next to this image.
 *
 * Request (`mcp-call/1`, at most 64 KiB, 1–20 calls):
 *   { "schema": "mcp-call/1",
 *     "calls": [ { "tool": "scan", "arguments": { "path": "." } } ] }
 * Path arguments (`path`, `project_root`, `baseline_root`, `advisory_db`) are
 * relative to the source root, or `@input/<i>` for an extra input. An
 * absolute path or a `..` segment is refused for that call.
 *
 * Output (`mcp-call-result/1`): the server's name and version, the protocol,
 * and per call the server's CallToolResult as returned, with its time in ms.
 * A tool's own error is a result (`isError: true`); the runner exits 0. It
 * exits 1 only for its own faults, with `error` set: { reason, detail }.
 *
 * The tree is unpacked under a fixed path, $TMPDIR/mcp-call/src (TMPDIR
 * defaults to /tmp), which must be empty or absent: two runs of the image on
 * the same inputs give the same paths, so their results compare equal once
 * the timings (`ms`, the tools' own `analysisMs`) are removed.
 */

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REQUEST_SCHEMA = 'mcp-call/1';
export const RESULT_SCHEMA = 'mcp-call-result/1';
export const MAX_REQUEST_BYTES = 64 * 1024;
export const MAX_CALLS = 20;
export const MAX_OUTPUT_BYTES = 4 * 1024 * 1024;
export const PATH_ARGS = ['path', 'project_root', 'baseline_root', 'advisory_db'];
const PROTOCOL = '2025-06-18';

export class RunnerError extends Error {
  constructor(reason, detail) {
    super(`${reason}: ${detail}`);
    this.reason = reason;
    this.detail = detail;
  }
}

/** Parses and checks a request's bytes; returns its calls. */
export function parseRequest(bytes) {
  if (bytes.length > MAX_REQUEST_BYTES) throw new RunnerError('request_too_large', `${bytes.length} bytes, at most ${MAX_REQUEST_BYTES}`);
  let req;
  try {
    req = JSON.parse(bytes.toString('utf8'));
  } catch (err) {
    throw new RunnerError('request_invalid', `not JSON: ${err.message}`);
  }
  if (req?.schema !== REQUEST_SCHEMA) throw new RunnerError('request_invalid', `schema must be ${REQUEST_SCHEMA}`);
  if (!Array.isArray(req.calls) || req.calls.length === 0 || req.calls.length > MAX_CALLS) {
    throw new RunnerError('request_invalid', `calls must hold 1 to ${MAX_CALLS} calls`);
  }
  for (const [i, c] of req.calls.entries()) {
    if (typeof c?.tool !== 'string' || c.tool === '') throw new RunnerError('request_invalid', `call ${i} has no tool`);
    if (c.arguments !== undefined && (typeof c.arguments !== 'object' || c.arguments === null || Array.isArray(c.arguments))) {
      throw new RunnerError('request_invalid', `call ${i}: arguments must be an object`);
    }
  }
  return req.calls.map((c) => ({ tool: c.tool, arguments: c.arguments ?? {} }));
}

/**
 * Rewrites a call's path arguments to absolute paths. Returns `{ args }`, or
 * `{ refused }` with the reason when a path would leave its root.
 */
export function rewritePaths(args, sourceRoot, extras = new Map()) {
  const out = { ...args };
  for (const key of PATH_ARGS) {
    const v = args[key];
    if (v === undefined) continue;
    if (typeof v !== 'string') return { refused: `${key} must be a string` };
    const m = /^@input\/(\d+)$/.exec(v);
    if (m) {
      const p = extras.get(Number(m[1]));
      if (!p) return { refused: `${key}: no input ${m[1]}` };
      out[key] = p;
      continue;
    }
    if (sourceRoot === null) return { refused: `${key}: no source tree was given` };
    if (isAbsolute(v) || v.split(/[\\/]/).includes('..')) return { refused: `${key}: path_outside_source (${v})` };
    out[key] = v === '' || v === '.' ? sourceRoot : join(sourceRoot, v);
  }
  return { args: out };
}

/** Refuses a tree holding a symbolic link that resolves outside it. */
export function checkTreeLinks(root) {
  const realRoot = realpathSync(root);
  const stack = [root];
  while (stack.length > 0) {
    const dir = stack.pop();
    for (const name of readdirSync(dir)) {
      const p = join(dir, name);
      const st = lstatSync(p);
      if (st.isSymbolicLink()) {
        let target;
        try {
          target = realpathSync(p);
        } catch {
          continue; // a dangling link reads as nothing
        }
        if (target !== realRoot && !target.startsWith(realRoot + sep)) {
          throw new RunnerError('source_link_outside', `${relative(root, p)} points outside the tree`);
        }
      } else if (st.isDirectory()) {
        stack.push(p);
      }
    }
  }
}

/** Makes a directory from a tar archive, or uses a directory as given; either way refuses a link out of it. Returns its path. */
export function prepareTree(input, scratch, name) {
  const st = statSync(input);
  if (st.isDirectory()) {
    const dir = resolve(input);
    checkTreeLinks(dir);
    return dir;
  }
  const dest = join(scratch, name);
  mkdirSync(dest, { recursive: true });
  // GNU tar strips a leading `/` and refuses members with `..`; owner and
  // modes from the archive are not kept.
  const r = spawnSync('tar', ['-xf', input, '-C', dest, '--no-same-owner', '--no-same-permissions'], { encoding: 'utf8' });
  if (r.status !== 0) throw new RunnerError('source_unreadable', (r.stderr || r.error?.message || `tar exited ${r.status}`).trim().slice(0, 500));
  checkTreeLinks(dest);
  return dest;
}

/** Resolves the inputs: from flags, or from an index of numbered inputs. */
export function resolveInputs({ request, source, inputsIndex }) {
  if (request) return { request, source: source ?? null, extras: new Map() };
  if (!inputsIndex) throw new RunnerError('request_missing', 'give --request, or --inputs-index (or set MCP_CALL_INPUTS)');
  let list;
  try {
    list = JSON.parse(readFileSync(inputsIndex, 'utf8'));
  } catch (err) {
    throw new RunnerError('request_missing', `cannot read the inputs index: ${err.message}`);
  }
  const base = dirname(resolve(inputsIndex));
  const byIndex = new Map();
  for (const e of Array.isArray(list) ? list : []) {
    if (Number.isInteger(e?.index)) byIndex.set(e.index, e.path ? resolve(base, e.path) : join(base, String(e.index)));
  }
  if (!byIndex.has(0)) throw new RunnerError('request_missing', 'the inputs index has no input 0 (the request)');
  const extras = new Map([...byIndex].filter(([i]) => i >= 2));
  return { request: byIndex.get(0), source: byIndex.get(1) ?? null, extras };
}

/** One stdio session with the server: initialize, then each call in order. */
export function runSession(serverArgv, env, calls, { timeoutMs = 15 * 60_000 } = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(serverArgv[0], serverArgv.slice(1), { env, stdio: ['pipe', 'pipe', 'inherit'] });
    const pending = new Map();
    let buf = '';
    let nextId = 1;
    let done = false;
    const timer = setTimeout(() => finish(new RunnerError('timed_out', `no end within ${timeoutMs} ms`)), timeoutMs);
    const finish = (err, value) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.stdin.end();
      child.kill('SIGTERM');
      if (err) reject(err);
      else resolvePromise(value);
    };
    const request = (method, params) =>
      new Promise((res) => {
        const id = nextId++;
        pending.set(id, res);
        child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
      });
    child.on('error', (err) => finish(new RunnerError('server_failed', err.message)));
    child.on('exit', (code) => finish(new RunnerError('server_failed', `the server exited (${code}) before the calls ended`)));
    child.stdout.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      let nl;
      while ((nl = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, nl).trim();
        buf = buf.slice(nl + 1);
        if (!line) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        const res = pending.get(msg.id);
        if (res) {
          pending.delete(msg.id);
          res(msg);
        }
      }
    });
    (async () => {
      const init = await request('initialize', { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'mcp-call', version: '1' } });
      if (!init.result) throw new RunnerError('server_failed', `initialize: ${JSON.stringify(init.error)}`);
      child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);
      const results = [];
      for (const call of calls) {
        if (call.refused) {
          results.push({ tool: call.tool, result: { content: [{ type: 'text', text: call.refused }], isError: true }, ms: 0 });
          continue;
        }
        const t0 = Date.now();
        const answer = await request('tools/call', { name: call.tool, arguments: call.arguments });
        const result = answer.result ?? { content: [{ type: 'text', text: `error ${answer.error?.code}: ${answer.error?.message}` }], isError: true };
        results.push({ tool: call.tool, result, ms: Date.now() - t0 });
      }
      finish(null, { server: init.result.serverInfo ?? null, protocol: init.result.protocolVersion ?? null, results });
    })().catch((err) => finish(err instanceof RunnerError ? err : new RunnerError('server_failed', err.message)));
  });
}

function defaultServer() {
  const here = dirname(fileURLToPath(import.meta.url));
  return resolve(here, '..', 'packages', 'mcp-server', 'dist', 'bin.js');
}

function parseFlags(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const m = /^--([a-z-]+)$/.exec(argv[i]);
    if (!m) throw new RunnerError('usage', `unexpected argument ${argv[i]}`);
    flags[m[1]] = argv[++i];
    if (flags[m[1]] === undefined) throw new RunnerError('usage', `--${m[1]} needs a value`);
  }
  return flags;
}

/** The whole run; returns the exit code. Writes output.json whenever it knows where. */
export async function main(argv, env = process.env) {
  let outDir;
  const output = { schema: RESULT_SCHEMA, server: null, protocol: null, results: [], error: null };
  try {
    const flags = parseFlags(argv);
    outDir = flags.out ?? env.MCP_CALL_OUT;
    if (!outDir) throw new RunnerError('usage', 'give --out, or set MCP_CALL_OUT');
    const inputs = resolveInputs({ request: flags.request, source: flags.source, inputsIndex: flags['inputs-index'] ?? env.MCP_CALL_INPUTS });
    if (!existsSync(inputs.request)) throw new RunnerError('request_missing', `no request at ${inputs.request}`);
    const calls = parseRequest(readFileSync(inputs.request));
    // A fixed scratch path, so the paths in a result are the same on every
    // run of the image and a result can be compared with another run's.
    const scratch = join(env.TMPDIR ?? tmpdir(), 'mcp-call');
    if (existsSync(scratch) && readdirSync(scratch).length > 0) throw new RunnerError('scratch_in_use', `${scratch} is not empty`);
    mkdirSync(scratch, { recursive: true });
    const sourceRoot = inputs.source ? prepareTree(inputs.source, scratch, 'src') : null;
    const extras = new Map();
    for (const [i, p] of inputs.extras) {
      extras.set(i, statSync(p).isDirectory() || /\.(tar|tgz|tar\.gz)$/.test(p) ? prepareTree(p, scratch, `input-${i}`) : p);
    }
    const prepared = calls.map((c) => {
      const r = rewritePaths(c.arguments, sourceRoot, extras);
      return r.refused ? { tool: c.tool, refused: r.refused } : { tool: c.tool, arguments: r.args };
    });
    const roots = [sourceRoot, ...extras.values()].filter(Boolean);
    const home = join(scratch, 'home');
    mkdirSync(home, { recursive: true });
    const serverEnv = {
      PATH: env.PATH ?? '/usr/local/bin:/usr/bin:/bin',
      HOME: home,
      TMPDIR: scratch,
      NODE_ENV: 'production',
      COGNIUM_CONFIG_DIR: join(scratch, 'config'),
      COGNIUM_MCP_ALLOWED_ROOTS: roots.join(':'),
    };
    const session = await runSession(['node', flags.server ?? defaultServer()], serverEnv, prepared);
    Object.assign(output, session);
  } catch (err) {
    const e = err instanceof RunnerError ? err : new RunnerError('runner_failed', err?.message ?? String(err));
    output.error = { reason: e.reason, detail: e.detail };
  }
  let text = JSON.stringify(output);
  if (Buffer.byteLength(text) > MAX_OUTPUT_BYTES) {
    text = JSON.stringify({ ...output, results: [], error: { reason: 'output_too_large', detail: `${Buffer.byteLength(text)} bytes, at most ${MAX_OUTPUT_BYTES}` } });
    output.error = { reason: 'output_too_large' };
  }
  if (outDir) {
    mkdirSync(outDir, { recursive: true });
    writeFileSync(join(outDir, 'output.json'), `${text}\n`);
  }
  if (output.error) process.stderr.write(`[mcp-call] ${output.error.reason}: ${output.error.detail ?? ''}\n`);
  return output.error ? 1 : 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exit(await main(process.argv.slice(2)));
}
