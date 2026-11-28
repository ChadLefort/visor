import type { EntryRecord } from '@earendil-works/pi-durable';
import type { Message } from '@visor/shared/types';
import * as z from 'zod';

/** A client's call and how it ended, kept in its chat for the owner; the chat's model never reads it. */
export const MCP_CALL_ENTRY = 'durable.mcp-call';

const McpCallSchema = z.object({
  name: z.string(),
  arguments: z.record(z.string(), z.unknown()),
  content: z.array(z.unknown()),
  isError: z.boolean(),
});

/** The call as the tool cards a model's own call gets. */
export const mcpCallMessages = (entry: EntryRecord): Message[] => {
  const call = McpCallSchema.safeParse(entry.data);

  if (!call.success) return [];

  const id = String(entry.id);
  const card = { role: 'tool' as const, toolName: call.data.name, toolCallId: id };

  return [
    {
      ...card,
      id: `${id}:call`,
      text: '',
      toolPhase: 'call',
      toolArguments: JSON.stringify(call.data.arguments),
    },
    {
      ...card,
      id: `${id}:result`,
      text: JSON.stringify(call.data.content),
      toolPhase: 'result',
      error: call.data.isError,
    },
  ];
};
