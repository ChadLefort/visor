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

import { createClientRequests } from './client-requests';
import type { ClientRequest } from './client-requests';
import { createLongCalls, importMcpTasks } from './long-calls';
import type { LongCalls, LongCallTiming } from './long-calls';
import { released } from './released';
import { loadToolSkills } from './skills/skills';
import type { ToolSkills } from './skills/skills';
import type { McpIdentity } from './tokens';

const importMcpServer = async () => {
  const [server, tasks, skillsFor] = await Promise.all([
    import('@modelcontextprotocol/server'),
    importMcpTasks(),
    loadToolSkills(),
  ]);

  return { server, tasks, skillsFor };
};

type McpServerModule = Awaited<ReturnType<typeof importMcpServer>>['server'];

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

const CLIENT_INSTRUCTIONS =
  'Visor is the agent app of the person you work for, whom these tools call the owner, and what you do with them there is real. Your calls run in a Visor chat named for you, where the owner sees each one. That chat is what a description means by this conversation, and the tools you were given are all there are, with nothing more to load.';

const instructionsFor = (identity: McpIdentity, skills: readonly string[]) =>
  identity.kind === 'chat'
    ? INSTRUCTIONS
    : [
        INSTRUCTIONS,
        CLIENT_INSTRUCTIONS,
        ...(skills.length
          ? [`Before work that takes several steps, read the guide to it: ${skills.join(', ')}.`]
          : []),
      ].join(' ');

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

type Caller = { identity: McpIdentity; request: ClientRequest };

type Serving = {
  McpServer: McpServerModule['McpServer'];
  calls: LongCalls;
  skillsFor: ToolSkills;
  session: McpSession;
};

const buildServer = async (
  { McpServer, calls, skillsFor, session }: Serving,
  { identity, request }: Caller,
  era: 'legacy' | 'modern',
) => {
  const tools = await session.tools(identity);
  const acts = identity.kind === 'client' && identity.tier !== 'read';
  const skills = acts ? skillsFor(tools) : undefined;
  // oxlint-disable-next-line visor/comments -- the 2025 protocol sends list changes only on a GET stream
  const listChanged = era === 'modern';

  const server = new McpServer(
    { name: AGENT_MCP_SERVER, title: 'Visor', version: startupBuild() ?? 'from source' },
    {
      instructions: instructionsFor(identity, skills?.uris ?? []),
      cacheHints: { 'tools/list': { ttlMs: 60_000, cacheScope: 'private' } },
      capabilities: { tools: { listChanged }, ...(skills ? { resources: { listChanged } } : {}) },
      extensions: [
        ...(era === 'modern' ? [calls.extension] : []),
        ...(skills ? [skills.extension] : []),
      ],
    },
  );

  for (const tool of tools) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: unchecked(tool.inputSchema),
        annotations: { title: tool.title, ...tool.annotations },
      },
      (args, ctx) =>
        calls.run(ctx, request.removed, async (signal) => {
          const { content, isError } = await request.track(tool.run(args, signal));

          return { content, ...(isError ? { isError } : {}) };
        }),
    );
  }

  return server;
};

// oxlint-disable-next-line visor/comments -- the SDK's tasks extension ties a task to its request's clientId
const callerId = (identity: McpIdentity) =>
  identity.kind === 'chat'
    ? `chat:${String(identity.conversationId)}`
    : `client:${identity.client.id}`;

const createServing = async (
  session: McpSession,
  callerOf: (authInfo: AuthInfo | undefined) => Caller | undefined,
  timing: LongCallTiming | undefined,
) => {
  const { server: sdk, tasks, skillsFor } = await loadMcpServer();
  const calls = createLongCalls(tasks, timing);
  const serving = { McpServer: sdk.McpServer, calls, skillsFor, session };

  const bus = new sdk.InMemoryServerEventBus();

  const handlerIn = (responseMode: 'auto' | 'sse') =>
    sdk.createMcpHandler(
      ({ authInfo, era }) => {
        const caller = callerOf(authInfo);

        if (!caller) throw new Error('This MCP request came without its caller.');

        return buildServer(serving, caller, era);
      },
      { bus, responseMode },
    );

  // oxlint-disable-next-line visor/comments -- Claude Code gives an HTTP server 60 seconds to start responding
  const toolCalls = handlerIn('sse');
  // oxlint-disable-next-line visor/comments -- the SDK can't set an error's HTTP status once its stream is open
  const others = handlerIn('auto');

  return {
    notify: others.notify,
    fetch: (request: Request, authInfo: AuthInfo) =>
      (request.headers.get('mcp-method') === 'tools/call' ? toolCalls : others).fetch(request, {
        authInfo,
      }),
    close: async () => {
      calls.close();
      await Promise.all([toolCalls.close(), others.close()]);
    },
  };
};

export const createAgentMcp = (session: McpSession, timing?: LongCallTiming) => {
  let servingPromise: ReturnType<typeof createServing> | undefined;
  const callers = new WeakMap<AuthInfo, Caller>();
  const requests = createClientRequests();

  const getServing = () =>
    (servingPromise ??= createServing(
      session,
      (authInfo) => authInfo && callers.get(authInfo),
      timing,
    ).catch((error: unknown) => {
      servingPromise = undefined;
      throw error;
    }));

  return {
    close: async () => {
      if (!servingPromise) return;

      await (await servingPromise).close();
    },
    toolsChanged: async () => {
      if (!servingPromise) return;

      const { notify } = await servingPromise;

      notify.toolsChanged();
      notify.resourcesChanged();
    },
    keepClients: requests.keep,
    fetch: async (raw: Request, identity: McpIdentity, finish?: () => void) => {
      const request = requests.open(identity, raw);
      // The token stays behind: the handlers need who it named, never the secret.
      const authInfo = { token: '', clientId: callerId(identity), scopes: [] };

      callers.set(authInfo, { identity, request });

      const answered = () => {
        request.answered();
        finish?.();
      };

      try {
        const { fetch } = await getServing();
        const response = await fetch(new Request(raw, { signal: request.signal }), authInfo);

        return released(response, answered);
      } catch (error) {
        answered();

        throw error;
      }
    },
  };
};

export type AgentMcp = ReturnType<typeof createAgentMcp>;
