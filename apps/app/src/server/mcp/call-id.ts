import type { ToolExecutionApi } from '@earendil-works/pi-durable';

const MCP = 'mcp-';

export const newMcpKey = () => `${MCP}${crypto.randomUUID()}`;

export const mcpParent = (task: string) => `${MCP}${task}`;

const isMcpCall = (callId: string) => {
  const [last = '', parent = '', ...outer] = callId.split('/').reverse();

  return last.startsWith(MCP) || (outer.length === 0 && parent.startsWith(MCP));
};

// oxlint-disable-next-line visor/comments -- Pi Durable counts a client's call through the MCP gate as a tool's
/** Whether a script made this call. A model behind the MCP gate calls like any other. */
export const fromScript = ({ caller, callId }: Pick<ToolExecutionApi, 'caller' | 'callId'>) =>
  caller === 'tools' && !isMcpCall(callId);
