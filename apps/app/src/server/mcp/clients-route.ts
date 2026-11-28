import { McpClientNameSchema, NewMcpClientSchema } from '@visor/shared/agent-mcp';
import { Hono } from 'hono';
import { createMiddleware } from 'hono/factory';
import * as z from 'zod/mini';

import { type ApiEnv, jsonBody, stillSignedIn } from '@/lib/http/middleware.server';

import type { McpTokens } from './tokens';

const RevokeSchema = z.object({ name: McpClientNameSchema });
const signedIn = stillSignedIn('Sign in to manage MCP clients.');

/** The refusal when the password is wrong, or nothing once it was right. */
type ConfirmPassword = (
  password: string,
  address: string,
  signal?: AbortSignal,
) => Promise<Response | undefined>;

// A token works without a session, so a session alone can't make one.
const passwordConfirmed = (confirmPassword: ConfirmPassword) =>
  createMiddleware<ApiEnv, string, { out: { json: { password: string } } }>(async (c, next) => {
    const refused = await confirmPassword(
      c.req.valid('json').password,
      c.env.address,
      c.req.raw.signal,
    );

    if (refused) return refused;

    await next();
  });

/** The MCP clients the owner let in: listed, made with the token shown this once, and taken out. */
export const createMcpClientRoutes = (
  clients: McpTokens['clients'],
  confirmPassword: ConfirmPassword,
) =>
  new Hono<ApiEnv>()
    .get('/mcp-clients', async (c) => c.json({ clients: await clients.list() }))
    .post(
      '/mcp-clients',
      jsonBody(NewMcpClientSchema),
      signedIn,
      passwordConfirmed(confirmPassword),
      async (c) => {
        const { name, tier } = c.req.valid('json');

        return c.json(await clients.create({ name, tier }), 201);
      },
    )
    .post('/mcp-clients/revoke', jsonBody(RevokeSchema), signedIn, async (c) =>
      c.json({ revoked: await clients.revoke(c.req.valid('json').name) }),
    );

export type McpClientsApp = ReturnType<typeof createMcpClientRoutes>;
