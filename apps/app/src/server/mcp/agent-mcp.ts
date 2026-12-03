import type { JsonObject } from '@earendil-works/pi-durable';
import type {
  AuthInfo,
  CallToolResult,
  JsonSchemaType,
  StandardSchemaWithJSON,
  ToolAnnotations,
} from '@modelcontextprotocol/server';
import { AGENT_MCP_SERVER } from '@visor/shared/tools/agent-mcp';
import * as z from 'zod/mini';

import { startupBuild } from '~/server/runtime/startup-timing';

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
  run: (args: JsonObject, signal: AbortSignal) => Promise<McpToolResult>;
};

export type McpSession = { tools: (identity: McpIdentity) => Promise<McpTool[]> };

const INSTRUCTIONS =
  "Visor's tools for its owner. Each one stands alone: what it needs is in its arguments, and a refused or failed call says why in its result.";

const ArgumentsSchema = z.catch(z.record(z.string(), z.json()), {});

// The chat's tool gate repairs, coerces and checks arguments as it does a model's, so the SDK's own
// check would only refuse what the gate takes.
const unchecked = (schema: JsonSchemaType): StandardSchemaWithJSON<JsonObject> => ({
  '~standard': {
    version: 1,
    vendor: 'visor',
    jsonSchema: { input: () => schema, output: () => schema },
    validate: (value: unknown) => ({ value: ArgumentsSchema.parse(value) }),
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

  for (const tool of await session.tools(identity)) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: unchecked(tool.inputSchema),
        annotations: { title: tool.title, ...tool.annotations },
      },
      async (args, ctx) => {
        const { content, isError } = await tool.run(args, ctx.mcpReq.signal);

        return { content, ...(isError ? { isError } : {}) };
      },
    );
  }

  return server;
};

export const createAgentMcp = (session: McpSession) => {
  let handlerPromise: Promise<McpHandler> | undefined;
  const callers = new WeakMap<AuthInfo, McpIdentity>();

  const getHandler = () =>
    (handlerPromise ??= loadMcpServer()
      .then((sdk) =>
        sdk.createMcpHandler((ctx) => {
          const identity = ctx.authInfo && callers.get(ctx.authInfo);

          if (!identity) throw new Error('This MCP request came without its caller.');

          return buildServer(sdk, session, identity);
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
      const authInfo = { token: '', clientId: identity.kind, scopes: [] };

      callers.set(authInfo, identity);

      return (await getHandler()).fetch(request, { authInfo });
    },
  };
};

export type AgentMcp = ReturnType<typeof createAgentMcp>;
