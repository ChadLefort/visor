import { CreateMcpClientSchema, McpClientNameSchema } from '@visor/shared/agent-mcp';
import { Hono } from 'hono';
import * as z from 'zod/mini';

import { type ApiEnv, jsonBody, stillSignedIn } from '@/lib/http/middleware.server';

import type { McpTokens } from './tokens';

const RevokeSchema = z.object({ name: McpClientNameSchema });
const signedIn = stillSignedIn('Sign in to manage MCP clients.');

/** The MCP clients the owner let in: listed, made with the token shown this once, and taken out. */
export const createMcpClientRoutes = (clients: McpTokens['clients']) =>
  new Hono<ApiEnv>()
    .get('/mcp-clients', async (c) => c.json({ clients: await clients.list() }))
    .post('/mcp-clients', jsonBody(CreateMcpClientSchema), signedIn, async (c) =>
      c.json(await clients.create(c.req.valid('json')), 201),
    )
    .post('/mcp-clients/revoke', jsonBody(RevokeSchema), signedIn, async (c) =>
      c.json({ revoked: await clients.revoke(c.req.valid('json').name) }),
    );

export type McpClientsApp = ReturnType<typeof createMcpClientRoutes>;
