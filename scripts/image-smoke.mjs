#!/usr/bin/env node
/**
 * Stdio smoke test for a built server: the image in CI, or the built package
 * on a laptop.
 *
 * Starts the command after `--`, speaks MCP to it over stdin and stdout
 * (initialize, initialized, tools/list), and checks that it answers as
 * @cognium/mcp-server with its core tools. Nothing is read from disk and no
 * tool is called, so it needs no allowed roots.
 *
 * Usage:
 *   node scripts/image-smoke.mjs -- docker run --rm -i cognium-mcp-server:ci
 *   node scripts/image-smoke.mjs -- node packages/mcp-server/dist/bin.js
 *
 * Exits 0 and prints one summary line, or exits 1 with the reason.
 */

import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

/** Tools every build must list; the rest may grow. */
export const REQUIRED_TOOLS = ['scan', 'taint_paths', 'explain_finding', 'list_entry_points', 'find_callers'];
export const SERVER_NAME = '@cognium/mcp-server';

/** Checks the two answers; returns the problems (empty when the smoke passes). */
export function checkAnswers(init, list) {
  const problems = [];
  const info = init?.result?.serverInfo;
  if (!info) problems.push(`initialize returned no serverInfo: ${JSON.stringify(init?.error ?? init)}`);
  else if (info.name !== SERVER_NAME) problems.push(`serverInfo.name is ${info.name}, not ${SERVER_NAME}`);
  const tools = list?.result?.tools;
  if (!Array.isArray(tools)) {
    problems.push(`tools/list returned no tools: ${JSON.stringify(list?.error ?? list)}`);
  } else {
    const names = new Set(tools.map((t) => t.name));
    for (const t of REQUIRED_TOOLS) if (!names.has(t)) problems.push(`tools/list lacks ${t}`);
  }
  return problems;
}

/** Runs the smoke against `argv` (command and arguments); resolves to `{ init, list }`. */
export function runSmoke(argv, { timeoutMs = 60_000 } = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(argv[0], argv.slice(1), { stdio: ['pipe', 'pipe', 'inherit'] });
    const answers = new Map();
    let buf = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error(`no answer within ${timeoutMs} ms`));
    }, timeoutMs);
    const send = (msg) => child.stdin.write(`${JSON.stringify(msg)}\n`);
    child.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (!answers.has(2)) reject(new Error(`server exited (${code}) before answering tools/list`));
    });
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
        if (msg.id === 1 && !answers.has(1)) {
          answers.set(1, msg);
          send({ jsonrpc: '2.0', method: 'notifications/initialized' });
          send({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} });
        } else if (msg.id === 2) {
          answers.set(2, msg);
          clearTimeout(timer);
          child.stdin.end();
          child.kill('SIGTERM');
          resolvePromise({ init: answers.get(1), list: msg });
        }
      }
    });
    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'image-smoke', version: '0' } },
    });
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const sep = process.argv.indexOf('--');
  const argv = sep >= 0 ? process.argv.slice(sep + 1) : [];
  if (argv.length === 0) {
    process.stderr.write('usage: node scripts/image-smoke.mjs -- <command> [args...]\n');
    process.exit(2);
  }
  try {
    const { init, list } = await runSmoke(argv);
    const problems = checkAnswers(init, list);
    if (problems.length > 0) {
      for (const p of problems) process.stdout.write(`${p}\n`);
      process.exit(1);
    }
    const info = init.result.serverInfo;
    process.stdout.write(`smoke ok: ${info.name} ${info.version}, protocol ${init.result.protocolVersion}, ${list.result.tools.length} tools\n`);
    process.exit(0);
  } catch (err) {
    process.stdout.write(`smoke failed: ${err instanceof Error ? err.message : String(err)}\n`);
    process.exit(1);
  }
}
