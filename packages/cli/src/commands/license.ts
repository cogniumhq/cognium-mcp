/**
 * `license set <token>` and `license show`. 5.0.0 ships without
 * the production verification key: `set` checks the token's form and
 * stores it; `show` reports `no-key` until the key lands in a 5.x minor.
 */
import type { Command } from 'commander';
import { mkdirSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { verifyLicence, parsePublicKeyEnv, configDir, ENV_LICENSE_PUBKEY, TOKEN_PREFIX } from '@cognium/mcp-server';
import { installStatus } from '../status.js';
import type { LoadCommandModulesResult } from '../loader.js';
import { EXIT } from '../exit-codes.js';

export function registerLicenseCommand(program: Command, loaded: LoadCommandModulesResult): void {
  const lic = program.command('license').description('store or show the licence token');

  lic
    .command('set <token>')
    .description(`store a ${TOKEN_PREFIX} token in the cognium config directory`)
    .action((token: string) => {
      const verdict = verifyLicence(token.trim(), { publicKeys: parsePublicKeyEnv(process.env[ENV_LICENSE_PUBKEY]) });
      if (verdict.status === 'malformed') {
        process.stderr.write(`cognium license: ${verdict.detail ?? 'not a licence token'}\n`);
        process.exitCode = EXIT.usage;
        return;
      }
      const dir = configDir();
      mkdirSync(dir, { recursive: true });
      const file = join(dir, 'license');
      writeFileSync(file, token.trim() + '\n', { mode: 0o600 });
      try { chmodSync(file, 0o600); } catch { /* best effort on filesystems without modes */ }
      process.stdout.write(`stored in ${file} (status: ${verdict.status}${verdict.detail ? `: ${verdict.detail}` : ''})\n`);
    });

  lic
    .command('show')
    .description('the licence state and the verdict on the configured token')
    .option('--json', 'as JSON')
    .action((opts: { json?: boolean }) => {
      const s = installStatus(loaded);
      const out = { state: s.enablement.state, licence: s.enablement.licence, configDir: configDir() };
      if (opts.json) process.stdout.write(JSON.stringify(out, null, 2) + '\n');
      else process.stdout.write(`licence state: ${out.state}\ntoken: ${out.licence.status}${out.licence.detail ? ` (${out.licence.detail})` : ''}\nconfig: ${out.configDir}\n`);
    });
}
