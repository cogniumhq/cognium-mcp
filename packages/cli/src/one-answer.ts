/**
 * One answer between the CLI and the MCP server (one-CLI plan, spec A3).
 *
 * `deadcode`, `reach` and `depcalls` with `-f json`, and `callers` /
 * `callees`, print what the server's own tool handler returns, the JSON text
 * an MCP client receives, byte for byte. The handlers are the server's
 * (`@cognium/mcp-server`, an exact dependency), so there is one
 * implementation, on one circle-ir pin.
 *
 * Two things differ from a call over MCP, and neither changes the answer for
 * the same request:
 * - the CLI is unconfined, like any command-line tool (no allowed roots);
 * - the CLI's list limit defaults to "everything" (an MCP client gets 500 by
 *   default and at most 5,000), because a file on disk is not a model's
 *   context window. `--limit <n>` asks for the tool's cut.
 */
import {
  floorEnablement,
  makeDependencyCallsHandler,
  makeFindCalleesHandler,
  makeFindCallersHandler,
  makeFindDeadCodeHandler,
  makeRemovalReachHandler,
  ProjectCache,
  type GraphToolOptions,
  type ToolContext,
  type ToolResult,
} from '@cognium/mcp-server';
import { UsageError } from './engine/utils/options.js';

/** The CLI's default list limit: no cut. */
export const NO_LIMIT = Number.MAX_SAFE_INTEGER;

export type OneAnswerTool = 'find_dead_code' | 'removal_reach' | 'dependency_calls' | 'find_callers' | 'find_callees';

/** A tool context for the CLI: its own cache, the floor enablement, unconfined. */
export function cliToolContext(): ToolContext {
  return { cache: new ProjectCache(1), enablement: floorEnablement() };
}

type Handler = (args: never) => Promise<ToolResult>;

function handlerFor(tool: OneAnswerTool, graph: GraphToolOptions): Handler {
  switch (tool) {
    case 'find_dead_code':
      return makeFindDeadCodeHandler(graph) as Handler;
    case 'removal_reach':
      return makeRemovalReachHandler(graph) as Handler;
    case 'dependency_calls':
      return makeDependencyCallsHandler(cliToolContext()) as Handler;
    case 'find_callers':
      return makeFindCallersHandler(cliToolContext()) as Handler;
    case 'find_callees':
      return makeFindCalleesHandler(cliToolContext()) as Handler;
  }
}

/** How many times each tool handler ran in this process (a test seam). */
export const handlerRuns: Record<string, number> = {};

/**
 * Run the tool's handler and return the JSON text an MCP client would
 * receive. A refusal from the tool is a usage error (exit 2), worded as the
 * tool words it.
 */
export async function toolAnswer(
  tool: OneAnswerTool,
  args: Record<string, unknown>,
  graph: GraphToolOptions = {},
): Promise<{ text: string; structured: Record<string, unknown> }> {
  handlerRuns[tool] = (handlerRuns[tool] ?? 0) + 1;
  const r = await handlerFor(tool, graph)(args as never);
  const text = r.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
  if (r.isError) throw new UsageError(text.replace(/^Error: /, ''));
  return { text, structured: r.structuredContent ?? (JSON.parse(text) as Record<string, unknown>) };
}

/** `--limit <n>`: a positive whole number, or undefined. */
export function parseLimit(raw: unknown): number | undefined {
  if (raw === undefined) return undefined;
  const s = String(raw).trim();
  if (!/^[1-9][0-9]*$/.test(s) || !Number.isSafeInteger(Number(s))) {
    throw new UsageError(`--limit expects a positive whole number, got '${String(raw)}'`);
  }
  return Number(s);
}
