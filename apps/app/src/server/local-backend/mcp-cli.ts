import { AGENT_MCP_PATH } from '@visor/shared/tools/agent-mcp';
import type { McpClient } from '@visor/shared/tools/agent-mcp';

import type { BackendClient } from './control';

type McpCommand =
  | { action: 'status' | 'list' }
  | { action: 'revoke'; name: string }
  | ({ action: 'create' } & Pick<McpClient, 'name' | 'tier'>);

const day = (time: number) => new Date(time).toISOString().slice(0, 10);

const clientLine = ({ name, tier, createdAt, lastUsedAt }: McpClient) =>
  `${name}  ${tier}  created ${day(createdAt)}  ${lastUsedAt ? `last used ${day(lastUsedAt)}` : 'never used'}`;

// Without a token the endpoint answers 401, which is it working.
const answers = async (endpoint: string) => {
  try {
    const response = await fetch(endpoint, { method: 'POST', signal: AbortSignal.timeout(3000) });

    return response.status === 401;
  } catch {
    return false;
  }
};

const statusText = (
  endpoint: string,
  reachable: boolean,
  clients: Awaited<ReturnType<BackendClient['mcpClients']>>,
) =>
  [
    `Visor's MCP endpoint: ${endpoint}`,
    reachable
      ? 'It answers, and asks every caller for a token.'
      : 'It did not answer as expected. Check the backend log.',
    clients.length
      ? `Clients:\n${clients.map((item) => `  ${clientLine(item)}`).join('\n')}`
      : 'No MCP clients.',
  ].join('\n');

export const runMcpCommand = async (
  client: Pick<BackendClient, 'origin' | 'mcpClients' | 'createMcpClient' | 'revokeMcpClient'>,
  command: McpCommand,
  json: boolean,
  log: (message: string) => void,
) => {
  const endpoint = `${client.origin}${AGENT_MCP_PATH}`;

  if (command.action === 'create') {
    const created = await client.createMcpClient(command);

    log(
      json
        ? JSON.stringify({ ...created, endpoint })
        : [
            `MCP client ${created.client.name} (${created.client.tier}) may now use Visor's tools.`,
            `Endpoint: ${endpoint}`,
            `Header:   Authorization: Bearer ${created.token}`,
            'This token is not shown again.',
          ].join('\n'),
    );

    return;
  }

  if (command.action === 'revoke') {
    if (!(await client.revokeMcpClient(command.name))) {
      throw new Error(`No MCP client is named ${command.name}.`);
    }

    log(`MCP client ${command.name} was revoked.`);

    return;
  }

  const clients = await client.mcpClients();

  if (command.action === 'list') {
    log(
      json ? JSON.stringify({ clients }) : clients.map(clientLine).join('\n') || 'No MCP clients.',
    );

    return;
  }

  const reachable = await answers(endpoint);

  if (json) {
    log(JSON.stringify({ endpoint, reachable, clients }));

    return;
  }

  log(statusText(endpoint, reachable, clients));
};
