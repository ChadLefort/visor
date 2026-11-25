import { defineExtension } from '@earendil-works/pi-durable';
import {
  createTurnTool,
  REAL_PARTS,
  type TurnHost,
  type TurnParts,
} from '@visor/antigravity/turn-tool';
import { AGENT_MCP_SERVER, chatMcpPath } from '@visor/shared/agent-mcp';

type Dependencies = {
  /** Where this machine reaches Visor, whose MCP server Antigravity calls for Visor's tools. */
  url: string;
  parts?: TurnParts;
};

/**
 * Antigravity as an agent in a chat: its turn tool and the questions it puts to the owner, which
 * wait here for an answer.
 */
export const createAntigravity = ({ url, parts }: Dependencies) => {
  const waiting = new Map<string, (optionId?: string) => void>();
  const key = (conversationId: string, id: string) => `${conversationId}:${id}`;
  const turnParts = parts ?? REAL_PARTS;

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
      tools: [createTurnTool(host, turnParts)],
    }),
    answer: (conversationId: string, id: string, optionId?: string) => {
      const settle = waiting.get(key(conversationId, id));

      settle?.(optionId);

      return Boolean(settle);
    },
    /** A deleted chat's server. */
    closeChat: turnParts.live.close,
    /** Every chat's server, for a sign-in, a sign-out or a shutdown. */
    close: turnParts.live.closeAll,
  };
};

export type Antigravity = ReturnType<typeof createAntigravity>;
