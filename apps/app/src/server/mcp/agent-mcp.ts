import {
  type CallToolResult,
  createMcpHandler,
  fromJsonSchema,
  type JsonSchemaType,
  McpServer,
  type ToolAnnotations,
} from '@modelcontextprotocol/server';

import { version } from '../../../package.json';

export type McpToolResult = {
  content: CallToolResult['content'];
  structured?: Record<string, unknown>;
  isError: boolean;
};

export type McpTool = {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchemaType;
  outputSchema?: JsonSchemaType;
  annotations: ToolAnnotations;
  run: (args: Record<string, unknown>, signal: AbortSignal) => Promise<McpToolResult>;
};

export type McpSession = { tools: () => Promise<McpTool[]> };

const INSTRUCTIONS =
  "Visor's tools for its owner. Each one stands alone: what it needs is in its arguments, and a refused or failed call says why in its result.";

const buildServer = async (session: McpSession) => {
  const server = new McpServer(
    { name: 'visor', title: 'Visor', version },
    {
      instructions: INSTRUCTIONS,
      cacheHints: { 'tools/list': { ttlMs: 60_000, cacheScope: 'private' } },
    },
  );

  const tools = (await session.tools()).toSorted((left, right) =>
    left.name.localeCompare(right.name),
  );

  for (const tool of tools)
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: fromJsonSchema(tool.inputSchema),
        ...(tool.outputSchema ? { outputSchema: fromJsonSchema(tool.outputSchema) } : {}),
        annotations: { title: tool.title, ...tool.annotations },
      },
      async (args, ctx) => {
        const { content, structured, isError } = await tool.run(
          args as Record<string, unknown>,
          ctx.mcpReq.signal,
        );

        return {
          content,
          ...(structured && !isError ? { structuredContent: structured } : {}),
          ...(isError ? { isError } : {}),
        };
      },
    );

  return server;
};

/** Visor's tools over MCP, in both protocol eras; who may call is the route's to decide. */
export const createAgentMcp = (session: McpSession) => createMcpHandler(() => buildServer(session));

export type AgentMcp = ReturnType<typeof createAgentMcp>;
