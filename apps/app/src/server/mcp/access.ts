import { getLogger } from '@logtape/logtape';

import { createAgentMcp } from './agent-mcp';
import type { McpSession } from './agent-mcp';
import type { McpClientRows } from './client-rows';
import type { LongCallTiming } from './long-calls';
import { createMcpTokens } from './tokens';
import type { McpTokens } from './tokens';

const logger = getLogger(['visor', 'mcp', 'access']);

export const createMcpAccess = (
  rows: McpClientRows,
  sessionFor: (tokens: McpTokens) => McpSession,
  timing?: LongCallTiming,
) => {
  const tokens = createMcpTokens(rows, { revoked: () => endRemovedClients() });
  const mcp = createAgentMcp(sessionFor(tokens), timing);

  const endRemovedClients = () => {
    tokens.clients.list().then(mcp.keepClients, (error: unknown) => {
      logger.error('The calls of removed MCP clients could not be ended: {error}', { error });
    });
  };

  return { tokens, mcp, endRemovedClients };
};
