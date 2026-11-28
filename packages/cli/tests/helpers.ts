import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PKG = join(dirname(fileURLToPath(import.meta.url)), '..');
export const BIN = join(PKG, 'dist', 'bin.js');
export const FIX = join(PKG, 'tests', 'fixtures');

export interface Run { code: number; stdout: string; stderr: string }

export function cognium(args: string[], env: Record<string, string> = {}, cwd = PKG): Run {
  const r = spawnSync(process.execPath, [BIN, ...args], {
    cwd,
    encoding: 'utf8',
    env: { ...process.env, COGNIUM_CLI_MODULES: 'none', NO_COLOR: '1', ...env },
    maxBuffer: 64 * 1024 * 1024,
  });
  return { code: r.status ?? -1, stdout: r.stdout, stderr: r.stderr };
}
