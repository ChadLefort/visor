import type { AgentChange, Extension } from '@earendil-works/pi-durable';
import { toolInfo } from '@visor/shared/tool-catalog';

/**
 * What a conversation may use: general chats leave development out, everything else the bot. A
 * voice chat is a general one that starts with the tools voice requests reach for already loaded.
 */
export type ChatScopes = { general: AgentChange; work: AgentChange; voice: AgentChange };

// Loaded when the day's voice chat starts, so a request doesn't wait on a tool_search round trip.
const VOICE_TOOLS = new Set([
  'home_assistant',
  'todo_list',
  'todo_add',
  'todo_complete',
  'calendar_list',
  'calendar_add',
]);

export const createChatScopes = (extensions: readonly Extension[]): ChatScopes => {
  const tools = extensions.flatMap((extension) => extension.tools ?? []);

  const general: AgentChange = {
    extensions: null,
    tools: { remove: tools.filter((tool) => toolInfo(tool.name)?.scope === 'development') },
  };

  return {
    general,
    voice: { ...general, modelTools: { add: tools.filter((tool) => VOICE_TOOLS.has(tool.name)) } },
    work: createWorkScope(extensions),
  };
};

const createWorkScope = (extensions: readonly Extension[]): AgentChange => ({
  extensions: {
    remove: extensions.filter(
      (extension) =>
        extension.tools?.length &&
        extension.tools.every((tool) => toolInfo(tool.name)?.scope === 'personal'),
    ),
  },
  tools: {
    remove: extensions
      .flatMap((extension) => extension.tools ?? [])
      .filter((tool) => toolInfo(tool.name)?.scope === 'personal'),
  },
});
