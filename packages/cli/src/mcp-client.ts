/**
 * Call one of the server's tools in this process, over an in-memory MCP
 * transport. A CLI command built on it gives the MCP tool's answer by
 * construction: it is the same handler on the same circle-ir pin.
 */
import { Client, InMemoryTransport } from '@modelcontextprotocol/client';
import { buildServer, UNCONFINED } from '@cognium/mcp-server';
import { version } from './version.js';

export interface ToolCallResult {
  readonly isError: boolean;
  readonly structured?: Record<string, unknown>;
  readonly text: string;
}

export async function callServerTool(name: string, args: Record<string, unknown>): Promise<ToolCallResult> {
  // The CLI runs where the user runs it, on the paths they name: unconfined,
  // like any command-line tool. The server's confinement is for MCP clients.
  const server = buildServer({ allowedRoots: UNCONFINED });
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'cognium', version });
  await server.connect(serverSide);
  await client.connect(clientSide);
  try {
    const r = (await client.callTool({ name, arguments: args })) as {
      isError?: boolean;
      structuredContent?: Record<string, unknown>;
      content?: Array<{ type: string; text?: string }>;
    };
    const text = (r.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('\n');
    return { isError: r.isError === true, ...(r.structuredContent ? { structured: r.structuredContent } : {}), text };
  } finally {
    await client.close();
    await server.close();
  }
}
