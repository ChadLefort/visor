import {
  hostHeaderValidationResponse,
  localhostAllowedHostnames,
} from '@modelcontextprotocol/server';
import { AGENT_MCP_PATH } from '@visor/shared/agent-mcp';
import { isLoopbackAddress } from '@visor/shared/network';
import { Hono } from 'hono';

import type { PublicEnv } from '@/lib/http/middleware.server';
import { json } from '@/lib/http/response.server';
import { requestPolicy } from '@/server/auth/request-policy';

import type { AgentMcp } from './agent-mcp';

type Access = {
  origin: string;
  /** Whether the request carries one of Visor's sign-ins. */
  signedIn: (request: Request) => Promise<boolean>;
};

/**
 * Visor's tools at one endpoint, open on this machine as the harnesses there reach it, and past it
 * only to a sign-in. A page of another site never reaches it.
 */
export const createMcpRoute = (mcp: AgentMcp, { origin, signedIn }: Access) =>
  new Hono<PublicEnv>().all(`${AGENT_MCP_PATH}/*`, async (c) => {
    const { raw } = c.req;
    const here = isLoopbackAddress(c.env.address);

    // A name that points at this machine only for a page's sake has none of these hosts.
    const rejected =
      requestPolicy.foreignOrigin(raw, origin) ??
      (here
        ? hostHeaderValidationResponse(raw, localhostAllowedHostnames())
        : requestPolicy.host(raw, origin));

    if (rejected) return rejected;

    if (!here && !(await signedIn(raw))) return json(401, { error: 'Sign in to use Visor.' });

    // Read here, so the request still has its body when a call looks in it for the client's name.
    const parsedBody: unknown = await raw
      .clone()
      .json()
      .catch(() => undefined);

    return mcp.fetch(raw, { parsedBody });
  });
