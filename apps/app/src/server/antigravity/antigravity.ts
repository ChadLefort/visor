import { type ConversationId, defineExtension } from '@earendil-works/pi-durable';
import { createLiveSessions } from '@visor/antigravity/live';
import { createTurnTool, type TurnHost, type TurnParts } from '@visor/antigravity/turn-tool';
import { AGENT_MCP_PATH, AGENT_MCP_SERVER } from '@visor/shared/agent-mcp';

import type { RunningTurn } from '@/server/mcp/gate';
import type { McpTokens } from '@/server/mcp/tokens';

type Dependencies = {
  url: string;
  tokens: Pick<McpTokens, 'openChat' | 'closeChat'>;
  parts?: TurnParts;
};

export const createAntigravity = ({ url, tokens, parts }: Dependencies) => {
  // A chat's token lasts as long as the server it was handed to.
  const live = createLiveSessions({
    onClosed: (chat) => tokens.closeChat(Number(chat) as ConversationId),
  });

  const turns = new Map<ConversationId, RunningTurn>();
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
      url: `${url}${AGENT_MCP_PATH}`,
      headers: [{ name: 'Authorization', value: `Bearer ${tokens.openChat(api.conversationId)}` }],
    }),
    during: async (api, context, turn) => {
      turns.set(api.conversationId, { api, context });

      try {
        return await turn();
      } finally {
        turns.delete(api.conversationId);
      }
    },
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
      tools: [createTurnTool(host, live, parts)],
    }),
    /** The turn running in a chat, which Antigravity's calls to Visor's tools run under. */
    turn: (chat: ConversationId) => turns.get(chat),
    answer: (conversationId: string, id: string, optionId?: string) => {
      const settle = waiting.get(key(conversationId, id));

      settle?.(optionId);

      return Boolean(settle);
    },
    closeChat: (chat: string) => live.close(chat),
    close: () => live.closeAll(),
  };
};

export type Antigravity = ReturnType<typeof createAntigravity>;
