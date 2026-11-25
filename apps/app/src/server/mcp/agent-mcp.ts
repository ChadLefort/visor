import { randomBytes } from 'node:crypto';
import { networkInterfaces } from 'node:os';

import { AGENT_MCP_PATH } from '@visor/shared/agent-mcp';
import { isRecord } from '@visor/shared/json-shape';
import { isLoopbackHost } from '@visor/shared/network';
import { Hono } from 'hono';
import * as z from 'zod';

import type { PublicEnv } from '@/lib/http/middleware.server';
import { json } from '@/lib/http/response.server';

const PROTOCOL_VERSION = '2025-06-18';

// The bridge reaches this backend at its public origin, which can come from the machine's own
// address rather than loopback; a session's token never works from another machine.
const isThisMachine = (address: string) =>
  isLoopbackHost(address) ||
  address === '::ffff:127.0.0.1' ||
  Object.values(networkInterfaces()).some((entries) =>
    entries?.some((entry) => entry.address === address || `::ffff:${entry.address}` === address),
  );

export type AgentMcpTool = {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
};

/** What one agent's session can use: the tools it is offered, and a way to run one. */
export type AgentMcpHost = {
  tools: () => Promise<AgentMcpTool[]>;
  call: (
    name: string,
    args: Record<string, unknown>,
    signal: AbortSignal,
  ) => Promise<{ text: string; isError: boolean }>;
};

const RequestSchema = z.object({
  jsonrpc: z.literal('2.0'),
  id: z.union([z.string(), z.number()]).optional(),
  method: z.string(),
  params: z.unknown().optional(),
});

const CallSchema = z.object({
  name: z.string(),
  arguments: z.record(z.string(), z.unknown()).optional(),
});

const answer = (id: string | number, result: unknown) => ({ jsonrpc: '2.0', id, result });

const failure = (id: string | number | null, code: number, message: string) => ({
  jsonrpc: '2.0',
  id,
  error: { code, message },
});

/**
 * Visor's own tools over MCP for an agent that brings its own file and shell tools. Each agent
 * session opens a host and gets a token only that session's bridge knows.
 */
export const createAgentMcp = () => {
  const hosts = new Map<string, AgentMcpHost>();

  const open = (host: AgentMcpHost) => {
    const token = randomBytes(32).toString('base64url');

    hosts.set(token, host);

    return { token, close: () => hosts.delete(token) };
  };

  const run = async (
    host: AgentMcpHost,
    message: z.infer<typeof RequestSchema>,
    signal: AbortSignal,
  ) => {
    const { id, method, params } = message;

    if (id === undefined) return undefined;

    if (method === 'initialize')
      return answer(id, {
        protocolVersion:
          isRecord(params) && typeof params.protocolVersion === 'string'
            ? params.protocolVersion
            : PROTOCOL_VERSION,
        capabilities: { tools: {} },
        serverInfo: { name: 'visor', version: '1' },
      });

    if (method === 'ping') return answer(id, {});

    if (method === 'tools/list') return answer(id, { tools: await host.tools() });

    if (method === 'tools/call') {
      const call = CallSchema.safeParse(params);

      if (!call.success) return failure(id, -32602, 'A tool call needs a name and its arguments.');

      const { text, isError } = await host.call(call.data.name, call.data.arguments ?? {}, signal);

      return answer(id, { content: [{ type: 'text', text }], isError });
    }

    return failure(id, -32601, `Visor doesn't answer ${method}.`);
  };

  const routes = new Hono<PublicEnv>().post(AGENT_MCP_PATH, async (c) => {
    if (!isThisMachine(c.env.address))
      return json(403, { error: 'This endpoint only answers on this machine.' });

    const token = /^Bearer (.+)$/.exec(c.req.header('authorization') ?? '')?.[1];
    const host = token ? hosts.get(token) : undefined;

    if (!host) return json(401, { error: 'This session is not open.' });

    const message = RequestSchema.safeParse(await c.req.json().catch(() => undefined));

    if (!message.success) return c.json(failure(null, -32700, "That isn't a JSON-RPC request."));

    try {
      const reply = await run(host, message.data, c.req.raw.signal);

      return reply ? c.json(reply) : c.body(null, 202);
    } catch (error) {
      return c.json(
        failure(
          message.data.id ?? null,
          -32603,
          error instanceof Error ? error.message : 'The tool failed.',
        ),
      );
    }
  });

  return { open, routes };
};

export type AgentMcp = ReturnType<typeof createAgentMcp>;
