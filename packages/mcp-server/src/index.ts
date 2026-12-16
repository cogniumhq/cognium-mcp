/**
 * The library entry for `@cognium/mcp-server`.
 *
 * Side-effect free by design: importing this package builds nothing, reads
 * nothing and connects nothing. A host that wants a server calls
 * `createServer()` (floor plus whatever optional modules are installed) or
 * `buildServer()` (exactly what it passes in). The stdio binary is `bin.ts`.
 */

export {
  buildServer,
  createServer,
  createHandler,
  discoverModules,
  resetDiscoveryForTests,
  SERVER_NAME,
  SERVER_VERSION,
  type BuildServerOptions,
  type Discovery,
} from './server.js';

export { startupLines } from './startup.js';

export {
  RootGuard,
  rootsFromEnv,
  resolveAllowedRoots,
  rootPathsFromList,
  effectiveGuard,
  ENV_ALLOWED_ROOTS,
  UNCONFINED,
  MAX_PATH_LENGTH,
  type AllowedRoots,
  type ClientRootsPolicy,
} from './roots.js';

export {
  MODULES_CAPABILITY,
  moduleStatus,
  statusInstructions,
  type ModuleStatus,
  type LoadedModuleStatus,
} from './status.js';

export {
  loadModules,
  moduleSpecifiers,
  circleIrVersion,
  checkCircleIrRange,
  majorMinor,
  isToolModule,
  DEFAULT_MODULE_SPECIFIERS,
  ENV_MODULES,
  type ToolModule,
  type ModuleRefusal,
  type LoadModulesOptions,
  type LoadModulesResult,
} from './modules.js';

export {
  computeEnablement,
  enablementForProcess,
  resetEnablementForTests,
  floorEnablement,
  configDir,
  ENV_ENDPOINT,
  ENV_LICENSE,
  ENV_LICENSE_PUBKEY,
  ENV_CONFIG_DIR,
  type Enablement,
  type LicenceState,
} from './enablement.js';

export {
  verifyLicence,
  encodeLicence,
  parsePublicKeyEnv,
  TOKEN_PREFIX,
  BUILTIN_PUBLIC_KEYS,
  ANY_KID,
  type LicencePayload,
  type LicenceStatus,
  type LicenceVerdict,
  type VerifyOptions,
} from './licence.js';

export { canonicalise, canonicalBytes, JcsError } from './jcs.js';

export { ProjectCache, type ProjectScanOptions } from './cache.js';
export { type ToolContext, type ToolResult } from './tools/types.js';

/**
 * The handlers behind the graph and navigation tools, for a host that
 * answers on its own door with the tool's own code: the `cognium` CLI's
 * `deadcode`, `reach`, `depcalls`, `callers` and `callees` print what these
 * return, so the CLI and the MCP tool give one answer.
 */
export {
  makeFindDeadCodeHandler,
  makeRemovalReachHandler,
  makeDiffStableIdsHandler,
  makeEntryPointIndexHandler,
  DEFAULT_GRAPH_FACT_LIMIT,
  MAX_GRAPH_FACT_LIMIT,
  type GraphToolOptions,
  type LanguageInput,
} from './tools/graph-facts.js';
export {
  makeDependencyCallsHandler,
  DEFAULT_DEPENDENCY_CALLS_LIMIT,
  MAX_DEPENDENCY_CALLS_LIMIT,
  type DependencyCallsArgs,
} from './tools/dependency-calls.js';
export { makeFindCallersHandler, makeFindCalleesHandler, MAX_NAVIGATION_ANSWERS, type NavigationArgs } from './tools/navigation.js';
