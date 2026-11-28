import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { defineExtension, defineTool, type ToolRegistration } from '@earendil-works/pi-durable';
import {
  McpClient,
  type McpTransport,
  StdioTransport,
  StreamableHttpTransport,
  toLlmContent,
  type Tool,
} from '@earendil-works/pi-mcp';
import type { Schema } from '@earendil-works/pi-schema';
import { getLogger } from '@logtape/logtape';
import type { McpServerInfo } from '@visor/shared/capabilities';
import { isLoopbackHost } from '@visor/shared/network';
import escapeStringRegexp from 'escape-string-regexp';
import * as z from 'zod';

const logger = getLogger(['visor', 'mcp', 'servers']);

const MCP_EXTENSION = 'durable.mcp';

type Exposure = 'codemode' | 'deferred' | 'direct' | 'hidden';

export type McpServerConfig = {
  name: string;
  description?: string;
  exposure: Exposure;
  toolExposure: Record<string, Exposure>;
  timeoutMs: number;
} & (
  | {
      transport: 'stdio';
      command: string;
      args: string[];
      env?: Record<string, string>;
      cwd?: string;
    }
  | { transport: 'http'; url: string; headers?: Record<string, string> }
);

const EXPOSURES: Exposure[] = ['codemode', 'deferred', 'direct', 'hidden'];

const exposure = (value: unknown): Exposure | undefined => {
  if (value === 'codemode-deferred') return 'codemode';

  return EXPOSURES.find((item) => item === value);
};

const strings = (value: Record<string, unknown> | undefined) =>
  value &&
  Object.fromEntries(
    Object.entries(value).flatMap(([key, item]) => (typeof item === 'string' ? [[key, item]] : [])),
  );

// Pi's own file, read leniently: a field that isn't what it should be is left out.
const ObjectSchema = z.record(z.string(), z.unknown());

const McpFileSchema = z.object({ mcpServers: ObjectSchema }).catch({ mcpServers: {} });

const McpEntrySchema = z.object({
  enabled: z.unknown().optional(),
  description: z.string().optional().catch(undefined),
  exposure: z.unknown().optional(),
  toolExposure: ObjectSchema.catch({}),
  timeout: z.number().positive().optional().catch(undefined),
  url: z.string().optional().catch(undefined),
  command: z.string().optional().catch(undefined),
  args: z.array(z.unknown()).catch([]),
  env: ObjectSchema.optional().catch(undefined),
  headers: ObjectSchema.optional().catch(undefined),
  cwd: z.string().optional().catch(undefined),
});

// `${NAME}` reads the owner's environment, as in Pi. `!command` values are not run here.
const expand = (values: Record<string, string> | undefined, env: NodeJS.ProcessEnv) =>
  values &&
  Object.fromEntries(
    Object.entries(values).map(([key, value]) => [
      key,
      value.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)\}/g, (_match, name: string) => env[name] ?? ''),
    ]),
  );

/** Where this Visor answers: the origin it is reached at, and its port on this machine. */
type OwnAddress = { origin: string; port: number };

// Visor's own endpoint as one of its own servers would hand a chat tools that run outside that chat.
const pointsHere = (address: string, { origin, port }: OwnAddress) => {
  const url = URL.parse(address);

  if (!url) return false;

  return (
    url.origin === new URL(origin).origin ||
    (isLoopbackHost(url.hostname) &&
      Number(url.port || (url.protocol === 'https:' ? 443 : 80)) === port)
  );
};

const serverOf = (
  name: string,
  value: unknown,
  own: OwnAddress,
  env: NodeJS.ProcessEnv,
): McpServerConfig[] => {
  const parsedEntry = McpEntrySchema.safeParse(value);

  if (!parsedEntry.success || !/^[\w-]{1,40}$/.test(name)) return [];

  const entry = parsedEntry.data;

  if (entry.enabled === false) return [];

  const base = {
    name,
    ...(entry.description === undefined ? {} : { description: entry.description }),
    exposure: exposure(entry.exposure) ?? 'codemode',
    toolExposure: Object.fromEntries(
      Object.entries(entry.toolExposure).flatMap(([tool, value]) => {
        const chosen = exposure(value);

        return chosen ? [[tool, chosen]] : [];
      }),
    ),
    timeoutMs: (entry.timeout ?? 60) * 1000,
  };

  if (entry.url !== undefined && pointsHere(entry.url, own)) {
    logger.info('MCP server {name} points at this Visor, so its chats do not load it.', { name });

    return [];
  }

  if (entry.url !== undefined)
    return [
      {
        ...base,
        transport: 'http',
        url: entry.url,
        headers: expand(strings(entry.headers), env),
      },
    ];

  if (entry.command === undefined) return [];

  return [
    {
      ...base,
      transport: 'stdio',
      command: entry.command,
      args: entry.args.filter((arg) => typeof arg === 'string'),
      env: expand(strings(entry.env), env),
      ...(entry.cwd === undefined ? {} : { cwd: entry.cwd }),
    },
  ];
};

/**
 * The servers in Pi's own `mcp.json`, so the Pi CLI and this app share one configuration. Entries with
 * `enabled: false` stay off; Settings can turn the others off too. An entry for this Visor itself,
 * which the Pi CLI may use, is left out here.
 */
export const readMcpConfig = (
  agentDir: string,
  own: OwnAddress,
  env: NodeJS.ProcessEnv = process.env,
) => {
  let parsed: unknown;

  try {
    parsed = JSON.parse(readFileSync(join(agentDir, 'mcp.json'), 'utf8'));
  } catch {
    // Absent or malformed MCP configuration offers no servers.

    return [];
  }

  const servers = McpFileSchema.parse(parsed).mcpServers;

  return Object.entries(servers).flatMap(([name, value]) => serverOf(name, value, own, env));
};

/** A tool's exposure: an exact name wins, then the first matching `*` pattern, then the server's. */
export const toolExposure = (server: McpServerConfig, tool: string): Exposure => {
  if (server.toolExposure[tool]) return server.toolExposure[tool];

  for (const [pattern, value] of Object.entries(server.toolExposure))
    if (
      pattern.includes('*') &&
      new RegExp(`^${pattern.split('*').map(escapeStringRegexp).join('.*')}$`).test(tool)
    )
      return value;

  return server.exposure;
};

// Providers allow tool names of at most 64 characters of [A-Za-z0-9_-].
export const mcpToolName = (server: string, tool: string) =>
  `mcp__${server}__${tool}`.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64);

const mcpToolRegistration = (
  server: McpServerConfig,
  tool: Tool,
  call: (
    name: string,
    args: Record<string, unknown>,
    signal?: AbortSignal,
  ) => ReturnType<McpClient['callTool']>,
  codemode: boolean,
): ToolRegistration | undefined => {
  const exposed = toolExposure(server, tool.name);

  if (exposed === 'hidden') return undefined;

  // Without code mode, its tools wait for tool_search like deferred ones.
  const scriptsOnly = exposed === 'codemode' && codemode;

  return defineTool({
    name: mcpToolName(server.name, tool.name),
    description: tool.description ?? tool.title ?? tool.name,
    parameters: {
      ...tool.inputSchema,
      type: 'object',
      properties: tool.inputSchema.properties ?? {},
    } as Schema<Record<string, unknown>>,
    ...(scriptsOnly ? { callers: ['tools'] as const } : {}),
    ...(exposed === 'deferred' || (exposed === 'codemode' && !codemode) ? { deferred: true } : {}),
    execute: async (args, _api, context) => {
      const result = await call(tool.name, args, context.abortSignal);

      // MCP reports tool failures in the result, not as protocol errors.
      return { output: toLlmContent(result), isError: result.isError === true };
    },
  });
};

type Connection = {
  config: McpServerConfig;
  client?: McpClient;
  tools: Tool[];
  status: McpServerInfo['status'];
  error?: string;
};

type McpTransportFactory = (config: McpServerConfig) => McpTransport;

const createTransport: McpTransportFactory = (config) =>
  config.transport === 'http'
    ? new StreamableHttpTransport({
        url: config.url,
        ...(config.headers ? { headers: config.headers } : {}),
      })
    : new StdioTransport({
        command: config.command,
        args: config.args,
        ...(config.env ? { env: config.env } : {}),
        ...(config.cwd ? { cwd: config.cwd } : {}),
        stderr: 'pipe',
      });

type McpServersOptions = {
  servers: () => McpServerConfig[];
  /** Called whenever a server's tools change, to install the extension again. */
  onChange: () => void;
  transport?: McpTransportFactory;
};

type McpServersContext = {
  options: McpServersOptions;
  connections: Map<string, Connection>;
  transport: McpTransportFactory;
  /** The servers Settings turned off at the last sync. */
  disabled: readonly string[];
};

const watchConnection = (context: McpServersContext, connection: Connection, client: McpClient) => {
  client.onNotification('notifications/tools/list_changed', () => {
    void client.listTools().then((tools) => {
      connection.tools = tools;
      context.options.onChange();
    });
  });
  client.onClose(() => {
    if (context.connections.get(connection.config.name) !== connection) return;

    connection.status = 'error';
    connection.error = 'The server closed the connection.';
    connection.tools = [];
    context.options.onChange();
  });
};

const connect = async (context: McpServersContext, connection: Connection) => {
  const client = new McpClient({
    name: 'visor',
    version: '1.0.0',
    requestTimeoutMs: connection.config.timeoutMs,
  });

  connection.client = client;
  connection.status = 'connecting';
  context.options.onChange();

  try {
    await client.connect(context.transport(connection.config));
    connection.tools = await client.listTools();
    connection.status = 'connected';
    delete connection.error;
    watchConnection(context, connection, client);
  } catch (error) {
    connection.status = 'error';
    connection.error = error instanceof Error ? error.message.slice(0, 300) : 'Could not connect.';
    connection.tools = [];
    await client.close().catch(() => {
      // The connection failure is already recorded; closing a failed client may also fail.
    });
  }

  context.options.onChange();
};

/** Connects newly enabled servers and closes the ones turned off. */
const syncServers = async (context: McpServersContext, disabled: readonly string[]) => {
  const { connections, options } = context;

  context.disabled = disabled;

  const wanted = new Map(
    options
      .servers()
      .filter((server) => !disabled.includes(server.name))
      .map((server) => [server.name, server]),
  );

  for (const [name, connection] of connections)
    if (!wanted.has(name) || !Bun.deepEquals(wanted.get(name), connection.config)) {
      connections.delete(name);
      await connection.client?.close().catch(() => {
        logger.warning('An obsolete MCP connection could not close.');
      });
    }

  const started = [...wanted.values()]
    .filter((server) => !connections.has(server.name))
    .map((config) => {
      const connection: Connection = { config, tools: [], status: 'connecting' };

      connections.set(config.name, connection);

      return connect(context, connection);
    });

  options.onChange();
  await Promise.allSettled(started);
};

const connectedTools = (connections: Map<string, Connection>, codemode: boolean) =>
  [...connections.values()].flatMap((connection) =>
    connection.status === 'connected' && connection.client
      ? connection.tools.flatMap((tool) => {
          const client = connection.client;

          const registration =
            client &&
            mcpToolRegistration(
              connection.config,
              tool,
              (name, args, signal) =>
                client.callTool(name, args, { ...(signal ? { signal } : {}) }),
              codemode,
            );

          return registration ? [registration] : [];
        })
      : [],
  );

const serverInfo = ({ options, connections, disabled }: McpServersContext): McpServerInfo[] =>
  options.servers().map((server) => {
    const connection = connections.get(server.name);

    return {
      name: server.name,
      description: server.description ?? '',
      transport: server.transport,
      status: disabled.includes(server.name) ? 'off' : (connection?.status ?? 'connecting'),
      tools: connection?.tools.length ?? 0,
      ...(connection?.error ? { error: connection.error } : {}),
    };
  });

/**
 * Connects the enabled servers and keeps their tools in the `durable.mcp` extension. Each server
 * connects on its own, so a slow or broken one never holds up the others.
 */
export const createMcpServers = (options: McpServersOptions) => {
  const context: McpServersContext = {
    options,
    connections: new Map(),
    transport: options.transport ?? createTransport,
    disabled: [],
  };

  const { connections } = context;

  return {
    /** Connects the servers Settings leaves on and closes the rest. */
    sync: (disabled: readonly string[] = []) => syncServers(context, disabled),
    extension: (codemode: boolean) =>
      defineExtension({ name: MCP_EXTENSION, tools: connectedTools(connections, codemode) }),
    namespaces: () =>
      options.servers().map((server) => ({
        name: server.name,
        prefix: mcpToolName(server.name, ''),
        ...(server.description ? { description: server.description } : {}),
      })),
    /** Each server's state, with the ones turned off at the last sync as off. */
    info: () => serverInfo(context),
    close: async () => {
      const open = [...connections.values()];

      connections.clear();
      await Promise.allSettled(open.map((connection) => connection.client?.close()));
    },
  };
};

export type McpServers = ReturnType<typeof createMcpServers>;
