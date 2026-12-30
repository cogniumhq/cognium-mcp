/**
 * The `cognium` command tree (contract §3), on commander, the one parser.
 */
import { Command, CommanderError } from 'commander';
import { computeEnablement } from '@cognium/mcp-server';
import { registerBaseCommands } from './commands/legacy.js';
import { registerInfoCommands } from './commands/info.js';
import { registerLicenseCommand } from './commands/license.js';
import { registerMcpCommand } from './commands/mcp.js';
import { registerDepsCommand } from './commands/deps.js';
import { registerNavigationCommands } from './commands/navigation.js';
import { refusalLine, type LoadCommandModulesResult } from './loader.js';
import { AI_COMMANDS, type CommandAnalysis, type CommandContext, type CommandRegistrar } from './module-contract.js';
import { makeAnalysis } from './analysis.js';
import { EXIT } from './exit-codes.js';
import { installStatus, statusLines } from './status.js';
import { applyLogLevel, applyFindingsInstrumentation } from './engine/engine.js';
import { termSafeError } from './engine/utils/term-safe.js';

/**
 * The context every module command gets. One `analysis` per run: the module's
 * commands and `scan --llm` share it, so a project is analysed once.
 */
export function moduleContext(
  loaded: LoadCommandModulesResult,
  env: NodeJS.ProcessEnv = process.env,
  analysis: CommandAnalysis = makeAnalysis(),
): CommandContext {
  return {
    enablement: computeEnablement({ installed: loaded.modules.length > 0, env }),
    analysis,
    exitCodes: EXIT,
  };
}

export function buildProgram(
  loaded: LoadCommandModulesResult,
  env: NodeJS.ProcessEnv = process.env,
  analysis?: CommandAnalysis,
): Command {
  const program = new Command('cognium');
  program
    .description('The open-source checking engine behind Cognium Autonomous Loop: static analysis, SBOM, dependency advisories and the MCP server.')
    .version(statusLines(installStatus(loaded, env)).join('\n'), '-V, --version', 'print versions and the licence state')
    .showHelpAfterError('(run cognium --help for usage)')
    .exitOverride()
    .configureOutput({ outputError: (str, write) => write(str) });
  program.hook('preAction', (_this, actionCommand) => {
    const o = actionCommand.opts() as { logLevel?: string };
    applyLogLevel(o.logLevel);
    applyFindingsInstrumentation();
  });

  const ctx = moduleContext(loaded, env, analysis);
  const scanLlmModule = loaded.modules.find((m) => m.scanLlm);
  registerBaseCommands(program, async (path, options) => {
    if (!scanLlmModule?.scanLlm) {
      process.stderr.write(refusalLine('scan --llm', loaded.refusals) + '\n');
      process.exitCode = EXIT.usage;
      return;
    }
    await scanLlmModule.scanLlm.run(path, options, ctx);
  });
  registerInfoCommands(program, loaded);
  registerLicenseCommand(program, loaded);
  registerMcpCommand(program);
  registerDepsCommand(program);
  registerNavigationCommands(program);

  // Optional modules: each registers its own commands. A name no module
  // serves gets a stub that prints one refusal line naming the install.
  const served = new Set<string>();
  for (const mod of loaded.modules) {
    try {
      mod.register(program as unknown as CommandRegistrar, ctx);
      for (const c of mod.commands) served.add(c);
    } catch (err) {
      process.stderr.write(`cognium: module ${mod.id}@${mod.version} failed to register: ${(err as Error).message}\n`);
    }
  }
  for (const name of AI_COMMANDS) {
    if (served.has(name)) continue;
    program
      .command(name, { hidden: false })
      .description(`(optional circle-ir-ai module) — not installed`)
      .allowUnknownOption(true)
      .allowExcessArguments(true)
      .action(() => {
        process.stderr.write(refusalLine(name, loaded.refusals) + '\n');
        process.exitCode = EXIT.usage;
      });
  }
  return program;
}

/** Parse and run. Resolves to the exit code. */
export async function run(argv: readonly string[], loaded: LoadCommandModulesResult, env: NodeJS.ProcessEnv = process.env): Promise<number> {
  const program = buildProgram(loaded, env);
  try {
    await program.parseAsync(argv as string[], { from: 'user' });
  } catch (err) {
    if (err instanceof CommanderError) {
      // Help and version displays are not errors.
      if (err.code === 'commander.helpDisplayed' || err.code === 'commander.help' || err.code === 'commander.version') return EXIT.ok;
      return EXIT.usage;
    }
    const name = (err as Error).name;
    if (name === 'UsageError') {
      process.stderr.write(`Error: ${termSafeError(err)}\n\nRun 'cognium --help' for usage information\n`);
      return EXIT.usage;
    }
    process.stderr.write(`Fatal error: ${termSafeError(err)}\n`);
    return EXIT.usage;
  }
  return typeof process.exitCode === 'number' ? process.exitCode : EXIT.ok;
}
