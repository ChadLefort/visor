import type {
  CallToolResult,
  JsonSchemaType,
  McpHandlerRequestOptions,
  ToolAnnotations,
} from '@modelcontextprotocol/server';
import { AGENT_MCP_SERVER } from '@visor/shared/agent-mcp';
import * as z from 'zod';

import { startupBuild } from '@/server/runtime/startup-timing';

import type { Clients } from './clients';

const importMcpServer = () => import('@modelcontextprotocol/server');

type McpServerModule = Awaited<ReturnType<typeof importMcpServer>>;

type McpHandler = ReturnType<McpServerModule['createMcpHandler']>;

let mcpServerModule: ReturnType<typeof importMcpServer> | undefined;

export const loadMcpServer = () =>
  (mcpServerModule ??= importMcpServer().catch((error: unknown) => {
    mcpServerModule = undefined;
    throw error;
  }));

export type McpToolResult = {
  content: CallToolResult['content'];
  structured?: Record<string, unknown>;
  isError: boolean;
};

export type McpCall = {
  signal: AbortSignal;
  request: Request | undefined;
  parsedBody?: unknown;
};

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

const buildServer = async (
  { fromJsonSchema, McpServer }: McpServerModule,
  session: McpSession,
  request: Request | undefined,
  parsedBody: unknown,
) => {
  const server = new McpServer(
    { name: AGENT_MCP_SERVER, title: 'Visor', version: startupBuild() ?? 'from source' },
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
          parsedBody,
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

export const MCP_SESSION_HEADER = 'Mcp-Session-Id';

const ClientInfoSchema = z.object({ name: z.string() });

const InitializeSchema = z.object({
  method: z.literal('initialize'),
  params: z.object({ clientInfo: ClientInfoSchema }),
});

const ClientMessageSchema = z.object({
  params: z.object({
    clientInfo: z.optional(ClientInfoSchema),
    _meta: z.optional(z.record(z.string(), z.unknown())),
  }),
});

export const parseMcpClientName = (body: unknown, metaKey: string) => {
  for (const message of Array.isArray(body) ? body : [body]) {
    const parsed = ClientMessageSchema.safeParse(message);

    if (!parsed.success) continue;

    const meta = ClientInfoSchema.safeParse(parsed.data.params._meta?.[metaKey]);
    const name = parsed.data.params.clientInfo?.name || (meta.success ? meta.data.name : undefined);

    if (name) return name;
  }

  return undefined;
};

export const createAgentMcp = (session: McpSession, clients: Clients) => {
  const bodies = new WeakMap<Request, unknown>();
  let handlerPromise: Promise<McpHandler> | undefined;

  const getHandler = () =>
    (handlerPromise ??= loadMcpServer()
      .then((sdk) =>
        sdk.createMcpHandler((ctx) =>
          buildServer(
            sdk,
            session,
            ctx.requestInfo,
            ctx.requestInfo ? bodies.get(ctx.requestInfo) : undefined,
          ),
        ),
      )
      .catch((error: unknown) => {
        handlerPromise = undefined;
        throw error;
      }));

  return {
    close: async () => {
      if (!handlerPromise) return;

      await (await handlerPromise).close();
    },
    fetch: async (request: Request, options: McpHandlerRequestOptions) => {
      if (options.parsedBody !== undefined) bodies.set(request, options.parsedBody);

      const response = await (await getHandler()).fetch(request, options);
      const hello = InitializeSchema.safeParse(options.parsedBody);

      if (!hello.success) return response;

      const headers = new Headers(response.headers);

      // 2025 clients send clientInfo only in initialize and repeat Mcp-Session-Id on later calls.
      headers.set(MCP_SESSION_HEADER, clients.begin(hello.data.params.clientInfo.name));

      return new Response(response.body, { status: response.status, headers });
    },
  };
};

export type AgentMcp = ReturnType<typeof createAgentMcp>;
