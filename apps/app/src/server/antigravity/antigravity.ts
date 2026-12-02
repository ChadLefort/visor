import type { Context } from '@earendil-works/chord/context';
import { defineExtension } from '@earendil-works/pi-durable';
import type { ConversationId, ToolExecutionApi } from '@earendil-works/pi-durable';
import { getLogger } from '@logtape/logtape';
import { createLiveSessions } from '@visor/antigravity/live';
import { createTurnTool } from '@visor/antigravity/turn-tool';
import type { TurnHost, TurnParts } from '@visor/antigravity/turn-tool';
import { AGENT_MCP_PATH, AGENT_MCP_SERVER } from '@visor/shared/agent-mcp';

import type { RunningTurn } from '~/server/mcp/gate';
import type { McpTokens } from '~/server/mcp/tokens';
import { readOwnedItem } from '~/server/workflow/documents';

import { turnLimits } from './limits';

type McpServer = NonNullable<ReturnType<TurnHost['mcp']>>;

const logger = getLogger(['visor', 'antigravity']);

// oxlint-disable-next-line visor/comments
// Antigravity's terms forbid sharing one person's entitlement with anyone else.
const OTHERS_WROTE =
  "Someone other than you has written in this chat, and Antigravity's terms keep your account to you, so it won't run here. Pick another model for this chat.";

type Dependencies = {
  url: string;
  readOnly: (api: ToolExecutionApi, context: Context) => Promise<boolean>;
  tokens: Pick<McpTokens, 'openChat' | 'closeChat'>;
  parts?: TurnParts;
};

export const createAntigravity = ({ url, readOnly, tokens, parts }: Dependencies) => {
  // A token lasts as long as the server it was handed to, so one closing late, after its chat's
  // next server started, takes back only its own.
  const handed = new WeakMap<McpServer, string>();

  const live = createLiveSessions({
    onClosed: (_chat, { mcp }) => {
      const token = mcp && handed.get(mcp);

      if (token) tokens.closeChat(token);
    },
  });

  const turns = new Map<ConversationId, RunningTurn>();
  const waiting = new Map<string, (optionId?: string) => void>();
  const key = (conversationId: string, id: string) => `${conversationId}:${id}`;

  const host: TurnHost = {
    settings: async (api, context) => {
      const { item } = await readOwnedItem(api, api.conversationId, context);

      if (item?.othersWrote) {
        logger.warning(
          'Antigravity refused chat {chat}, which someone other than the owner wrote in.',
          {
            chat: item.key,
          },
        );

        throw new Error(OTHERS_WROTE);
      }

      const { cwd, callable } = await api.agent(context);
      const limits = turnLimits(callable, await readOnly(api, context));

      return { ...(cwd ? { cwd } : {}), ...(limits ? { limits } : {}) };
    },
    mcp: (api) => {
      const token = tokens.openChat(api.conversationId);

      const server: McpServer = {
        type: 'http',
        name: AGENT_MCP_SERVER,
        url: `${url}${AGENT_MCP_PATH}`,
        headers: [{ name: 'Authorization', value: `Bearer ${token}` }],
      };

      handed.set(server, token);

      return server;
    },
    during: async (api, context, turn) => {
      const running = { api, context };

      turns.set(api.conversationId, running);

      try {
        return await turn();
      } finally {
        // A turn that ends after the chat's next one began leaves that one in place.
        if (turns.get(api.conversationId) === running) turns.delete(api.conversationId);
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
