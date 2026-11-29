/**
 * A small stand-in for the parts of Bun's test-time API that the tests ported
 * from cognium-dev 4.25.0 use (`Bun.spawn(['bun', 'run', CLI, ...args])`,
 * `Bun.file(p).text()`, `import.meta.dir`), so those tests run under vitest
 * against the built `cognium` binary with their bodies unchanged.
 */
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { BIN } from './helpers.js';

export const TEST_DIR = dirname(fileURLToPath(import.meta.url));

interface SpawnOptions { cwd?: string; env?: NodeJS.ProcessEnv; stdout?: string; stderr?: string }

export const Bun = {
  /** `cmd` is `['bun', 'run', <cli source>, ...args]`; the args go to `cognium`. */
  spawn(cmd: string[], opts: SpawnOptions = {}) {
    const child = spawn(process.execPath, [BIN, ...cmd.slice(3)], {
      cwd: opts.cwd,
      env: { ...(opts.env ?? process.env), COGNIUM_CLI_MODULES: 'none' },
    });
    const exited = new Promise<number>(res => child.on('close', code => res(code ?? -1)));
    return {
      stdout: Readable.toWeb(child.stdout) as unknown as ReadableStream,
      stderr: Readable.toWeb(child.stderr) as unknown as ReadableStream,
      exited,
    };
  },
  file(path: string) {
    return { text: async (): Promise<string> => readFileSync(path, 'utf8') };
  },
};
