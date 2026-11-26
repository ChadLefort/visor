import { AGENT_MCP_PATH } from '@visor/shared/agent-mcp';
import { isLoopbackAddress } from '@visor/shared/network';
import { Hono } from 'hono';

import type { PublicEnv } from '@/lib/http/middleware.server';
import { json } from '@/lib/http/response.server';
import { requestPolicy } from '@/server/auth/request-policy';

import { type AgentMcp, loadMcpServer } from './agent-mcp';

type Access = {
  origin: string;
  signedIn: (request: Request) => Promise<boolean>;
};

export const createMcpRoute = (mcp: AgentMcp, { origin, signedIn }: Access) =>
  new Hono<PublicEnv>().all(`${AGENT_MCP_PATH}/*`, async (c) => {
    const { raw } = c.req;
    const here = isLoopbackAddress(c.env.address);
    let rejected = requestPolicy.foreignOrigin(raw, origin);

    // Block DNS rebinding on loopback and foreign browser origins everywhere.
    if (!rejected) {
      if (here) {
        const { hostHeaderValidationResponse, localhostAllowedHostnames } = await loadMcpServer();

        rejected = hostHeaderValidationResponse(raw, localhostAllowedHostnames());
      } else rejected = requestPolicy.host(raw, origin);
    }

    if (rejected) return rejected;

    if (!here && !(await signedIn(raw))) return json(401, { error: 'Sign in to use Visor.' });

    // Clone before parsing so the MCP handler can still read the raw body on malformed JSON.
    const parsedBody: unknown = await raw
      .clone()
      .json()
      .catch(() => undefined);

    return mcp.fetch(raw, { parsedBody });
  });
