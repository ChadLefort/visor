import type { AgentChange, Extension } from '@earendil-works/pi-durable';
import { TOOL_NAMES, toolInfo } from '@visor/shared/tools/tool-catalog';

export type ChatScopes = { general: AgentChange; work: AgentChange; voice: AgentChange };

export const fitsConversation = (name: string, personal: boolean) => {
  const scope = toolInfo(name)?.scope;

  return !scope || (scope === 'personal') === personal;
};

// Loaded when the day's voice chat starts, so a request doesn't wait on a tool_search round trip.
const VOICE_TOOLS = new Set(['home_assistant', 'todos', 'calendar']);

// oxlint-disable-next-line visor/comments
// Workflows check tickets with screenshots, so staged work never waits on a tool_search for them.
export const STAGED_TOOLS = [TOOL_NAMES.screen];

export const createChatScopes = (extensions: readonly Extension[]): ChatScopes => {
  const tools = extensions.flatMap((extension) => extension.tools ?? []);

  const general: AgentChange = {
    extensions: null,
    tools: { remove: tools.filter((tool) => !fitsConversation(tool.name, true)) },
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
        extension.tools.every((tool) => !fitsConversation(tool.name, false)),
    ),
  },
  tools: {
    remove: extensions
      .flatMap((extension) => extension.tools ?? [])
      .filter((tool) => !fitsConversation(tool.name, false)),
  },
});
