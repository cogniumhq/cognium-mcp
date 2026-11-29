/**
 * The library entry for `cognium`: the program builder, the module loader
 * and the command-module contract, for hosts and tests. Importing it runs
 * nothing.
 */
export { buildProgram, run, moduleContext } from './program.js';
export { loadCommandModules, commandModuleSpecifiers, isCommandModule, refusalLine, type CommandModuleRefusal, type LoadCommandModulesResult } from './loader.js';
export { installStatus, statusLines, type InstallStatus } from './status.js';
export { EXIT } from './exit-codes.js';
export { version } from './version.js';
export * from './module-contract.js';
