import { isLoopbackHost } from '@visor/shared/network';
import { AGENT_MCP_PATH } from '@visor/shared/tools/agent-mcp';
import { Hono } from 'hono';

import type { PublicEnv } from '~/lib/http/middleware.server';
import { json } from '~/lib/http/response.server';
import { bearerKey } from '~/server/auth/key-hash';
import { requestPolicy } from '~/server/auth/request-policy';

import type { AgentMcp } from './agent-mcp';
import type { McpTokens } from './tokens';

type Access = {
  origin: string;
  tokens: Pick<McpTokens, 'identify'>;
  finish?: (request: Request) => (() => void) | undefined;
};

// A 2025 client is answered with an event stream, which is whole only once it has been read or dropped.
const released = (response: Response, finish: (() => void) | undefined) => {
  if (!finish || !response.body || response.headers.get('Content-Type') !== 'text/event-stream') {
    return response;
  }

  const reader = response.body.getReader();

  const body = new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      const chunk = await reader.read().catch((error: unknown) => {
        finish();
        controller.error(error);
      });

      if (!chunk) return;

      if (!chunk.done) {
        controller.enqueue(chunk.value);

        return;
      }

      finish();
      controller.close();
    },
    cancel: (reason) => {
      finish();

      return reader.cancel(reason);
    },
  });

  return new Response(body, response);
};

// A loopback name can't be made to point here from another site, which is what the Host check is for.
const loopbackHost = (request: Request) => {
  const host = request.headers.get('host');

  const name = host === null ? undefined : URL.parse(`http://${host}`)?.hostname;

  return name !== undefined && isLoopbackHost(name);
};

export const createMcpRoute = (mcp: Pick<AgentMcp, 'fetch'>, { origin, tokens, finish }: Access) =>
  new Hono<PublicEnv>().all(`${AGENT_MCP_PATH}/*`, async (c) => {
    const { raw } = c.req;

    const rejected =
      requestPolicy.foreignOrigin(raw, origin) ??
      (loopbackHost(raw) ? undefined : requestPolicy.host(raw, origin));

    if (rejected) return rejected;

    const { pathname } = new URL(raw.url);

    // Stateless, so a POST is all it answers. A 2025 client's GET for a stream of its own is turned
    // down the same with or without its token, which the LAN proxy passes on only with a POST.
    if (pathname === AGENT_MCP_PATH && raw.method !== 'POST') {
      return json(405, { error: 'Send MCP requests as POST.' }, { Allow: 'POST' });
    }

    const identity = await tokens.identify(bearerKey(raw.headers.get('authorization')));

    if (!identity) {
      return json(
        401,
        { error: "Send one of Visor's MCP tokens as a Bearer token." },
        { 'WWW-Authenticate': 'Bearer' },
      );
    }

    if (pathname !== AGENT_MCP_PATH) return json(404, { error: 'Not found.' });

    return released(await mcp.fetch(raw, identity), finish?.(raw));
  });
