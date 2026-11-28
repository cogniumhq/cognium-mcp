#!/usr/bin/env node
/** The `cognium` binary. */
import { loadCommandModules } from './loader.js';
import { run } from './program.js';

const loaded = await loadCommandModules();
for (const r of loaded.refusals) process.stderr.write(`cognium: module ${r.specifier} refused: ${r.reason}\n`);
const code = await run(process.argv.slice(2), loaded);
process.exitCode = code;
