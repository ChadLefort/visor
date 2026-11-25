import {
  type CallToolResult,
  createMcpHandler,
  fromJsonSchema,
  type JsonSchemaType,
  type McpHandlerRequestOptions,
  McpServer,
  type ToolAnnotations,
} from '@modelcontextprotocol/server';
import * as z from 'zod';

import { version } from '../../../package.json';
import type { Clients } from './clients';

export type McpToolResult = {
  content: CallToolResult['content'];
  structured?: Record<string, unknown>;
  isError: boolean;
};

/** What a call comes with: its own cancellation and the request it arrived in. */
export type McpCall = { signal: AbortSignal; request: Request | undefined };

export type McpTool = {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchemaType;
  outputSchema?: JsonSchemaType;
  annotations: ToolAnnotations;
  run: (args: Record<string, unknown>, call: McpCall) => Promise<McpToolResult>;
};

export type McpSession = { tools: () => Promise<McpTool[]> };

const INSTRUCTIONS =
  "Visor's tools for its owner. Each one stands alone: what it needs is in its arguments, and a refused or failed call says why in its result.";

const buildServer = async (session: McpSession, request: Request | undefined) => {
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
        const { content, structured, isError } = await tool.run(args as Record<string, unknown>, {
          signal: ctx.mcpReq.signal,
          request,
        });

        return {
          content,
          ...(structured && !isError ? { structuredContent: structured } : {}),
          ...(isError ? { isError } : {}),
        };
      },
    );

  return server;
};

const InitializeSchema = z.object({
  method: z.literal('initialize'),
  params: z.object({ clientInfo: z.object({ name: z.string() }) }),
});

/**
 * Visor's tools over MCP, in both protocol eras; who may call is the route's to decide. A 2025
 * client that introduces itself is handed a session id to repeat, so its calls can be told apart.
 */
export const createAgentMcp = (session: McpSession, clients: Clients) => {
  const handler = createMcpHandler((ctx) => buildServer(session, ctx.requestInfo));

  return {
    close: handler.close,
    fetch: async (request: Request, options: McpHandlerRequestOptions) => {
      const response = await handler.fetch(request, options);
      const hello = InitializeSchema.safeParse(options.parsedBody);

      if (!hello.success) return response;

      const headers = new Headers(response.headers);

      headers.set('Mcp-Session-Id', clients.begin(hello.data.params.clientInfo.name));

      return new Response(response.body, { status: response.status, headers });
    },
  };
};

export type AgentMcp = ReturnType<typeof createAgentMcp>;
