import type { CallToolResult, JsonSchemaType, ToolAnnotations } from '@modelcontextprotocol/server';
import { AGENT_MCP_SERVER } from '@visor/shared/agent-mcp';

import { startupBuild } from '@/server/runtime/startup-timing';

import type { McpIdentity } from './tokens';

const importMcpServer = () => import('@modelcontextprotocol/server');

type McpServerModule = Awaited<ReturnType<typeof importMcpServer>>;

type McpHandler = ReturnType<McpServerModule['createMcpHandler']>;

let mcpServerModule: ReturnType<typeof importMcpServer> | undefined;

const loadMcpServer = () =>
  (mcpServerModule ??= importMcpServer().catch((error: unknown) => {
    mcpServerModule = undefined;
    throw error;
  }));

export type McpToolResult = {
  content: CallToolResult['content'];
  isError: boolean;
};

export type McpTool = {
  name: string;
  title: string;
  description: string;
  inputSchema: JsonSchemaType;
  annotations: ToolAnnotations;
  run: (args: Record<string, unknown>, signal: AbortSignal) => Promise<McpToolResult>;
};

/** The tools one caller gets, which its token decides. */
export type McpSession = { tools: (identity: McpIdentity) => Promise<McpTool[]> };

const INSTRUCTIONS =
  "Visor's tools for its owner. Each one stands alone: what it needs is in its arguments, and a refused or failed call says why in its result.";

// The chat's tool gate repairs, coerces and checks arguments as it does a model's, so the SDK's own
// check would only refuse what the gate takes.
const unchecked = (schema: JsonSchemaType) => ({
  '~standard': {
    version: 1 as const,
    vendor: 'visor',
    jsonSchema: { input: () => schema, output: () => schema },
    validate: (value: unknown) => ({ value }),
  },
});

const buildServer = async (
  { McpServer }: McpServerModule,
  session: McpSession,
  identity: McpIdentity,
) => {
  const server = new McpServer(
    { name: AGENT_MCP_SERVER, title: 'Visor', version: startupBuild() ?? 'from source' },
    {
      instructions: INSTRUCTIONS,
      cacheHints: { 'tools/list': { ttlMs: 60_000, cacheScope: 'private' } },
    },
  );

  for (const tool of await session.tools(identity))
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: unchecked(tool.inputSchema),
        annotations: { title: tool.title, ...tool.annotations },
      },
      async (args, ctx) => {
        const { content, isError } = await tool.run(
          args as Record<string, unknown>,
          ctx.mcpReq.signal,
        );

        return { content, ...(isError ? { isError } : {}) };
      },
    );

  return server;
};

export const createAgentMcp = (session: McpSession) => {
  let handlerPromise: Promise<McpHandler> | undefined;

  const getHandler = () =>
    (handlerPromise ??= loadMcpServer()
      .then((sdk) =>
        sdk.createMcpHandler((ctx) => {
          // Only fetch below fills extra, with the caller its token named.
          return buildServer(sdk, session, ctx.authInfo?.extra?.identity as McpIdentity);
        }),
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
    fetch: async (request: Request, identity: McpIdentity) => {
      // The token stays behind: the handlers need who it named, never the secret.
      const authInfo = { token: '', clientId: identity.kind, scopes: [], extra: { identity } };

      return (await getHandler()).fetch(request, { authInfo });
    },
  };
};

export type AgentMcp = ReturnType<typeof createAgentMcp>;
