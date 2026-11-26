import { defineExtension } from '@earendil-works/pi-durable';
import {
  closeAntigravityChat,
  closeAntigravityChats,
  createTurnTool,
  type TurnHost,
  type TurnParts,
} from '@visor/antigravity/turn-tool';
import { AGENT_MCP_SERVER, chatMcpPath } from '@visor/shared/agent-mcp';

type Dependencies = {
  url: string;
  parts?: TurnParts;
};

export const createAntigravity = ({ url, parts }: Dependencies) => {
  const waiting = new Map<string, (optionId?: string) => void>();
  const key = (conversationId: string, id: string) => `${conversationId}:${id}`;

  const host: TurnHost = {
    settings: async (api, context) => {
      const { cwd } = await api.agent(context);

      return cwd ? { cwd } : {};
    },
    mcp: (api) => ({
      type: 'http',
      name: AGENT_MCP_SERVER,
      url: `${url}${chatMcpPath(String(api.conversationId))}`,
      headers: [],
    }),
    answer: (api, id, signal) =>
      new Promise((resolve) => {
        const at = key(String(api.conversationId), id);

        const settle = (optionId?: string) => {
          waiting.delete(at);
          signal.removeEventListener('abort', onAbort);
          resolve(optionId);
        };

        const onAbort = () => settle();

        waiting.set(at, settle);
        signal.addEventListener('abort', onAbort, { once: true });
      }),
  };

  return {
    extension: defineExtension({
      name: 'durable.antigravity',
      tools: [createTurnTool(host, parts)],
    }),
    answer: (conversationId: string, id: string, optionId?: string) => {
      const settle = waiting.get(key(conversationId, id));

      settle?.(optionId);

      return Boolean(settle);
    },
    closeChat: (chat: string) => (parts ? parts.live.close(chat) : closeAntigravityChat(chat)),
    close: () => (parts ? parts.live.closeAll() : closeAntigravityChats()),
  };
};

export type Antigravity = ReturnType<typeof createAntigravity>;
