const MCP = 'mcp-';

export const newMcpKey = () => `${MCP}${crypto.randomUUID()}`;

export const mcpParent = (task: string) => `${MCP}${task}`;

export const isMcpCall = (callId: string) => {
  const [last = '', parent = '', ...outer] = callId.split('/').reverse();

  return last.startsWith(MCP) || (outer.length === 0 && parent.startsWith(MCP));
};
