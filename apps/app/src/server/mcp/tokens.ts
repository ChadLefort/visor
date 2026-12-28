import { randomBytes, randomUUID } from 'node:crypto';

import type { ConversationId } from '@earendil-works/pi-durable';
import { RequestError } from '@visor/shared/responses';
import { MCP_TOKEN_PREFIX } from '@visor/shared/tools/agent-mcp';
import type { CreatedMcpClient, McpClient } from '@visor/shared/tools/agent-mcp';
import type { McpTier } from '@visor/shared/tools/tool-catalog';

import { hashKey } from '~/server/auth/key-hash';

import type { McpClientRow, McpClientRows } from './client-rows';

export type McpIdentity =
  | { kind: 'chat'; conversationId: ConversationId; tier: McpTier }
  | { kind: 'client'; client: McpClientRow; tier: McpTier };

const mint = () => `${MCP_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;

// A chat's own tool set is what holds its turn, so its token asks for nothing less.
const CHAT_TIER: McpTier = 'automation';

const USED_EVERY_MS = 60_000;

const shown = ({ id, name, tier, createdAt, lastUsedAt }: McpClientRow): McpClient => ({
  id,
  name,
  tier,
  createdAt: createdAt.getTime(),
  ...(lastUsedAt ? { lastUsedAt: lastUsedAt.getTime() } : {}),
});

type TokenOptions = { now?: () => number; revoked?: () => void };

const mcpClients = (rows: McpClientRows, { now, revoked }: Required<TokenOptions>) => ({
  list: async () => (await rows.all()).map(shown),
  create: async ({ name, tier }: Pick<McpClient, 'name' | 'tier'>): Promise<CreatedMcpClient> => {
    const token = mint();

    const row: McpClientRow = {
      id: randomUUID(),
      name,
      tokenHash: hashKey(token),
      tier,
      conversationId: null,
      createdAt: new Date(now()),
      lastUsedAt: null,
    };

    if (!(await rows.insert(row))) {
      throw new RequestError('invalid-request', `An MCP client named ${name} already exists.`);
    }

    return { client: shown(row), token };
  },
  revoke: async (name: string) => {
    const removed = await rows.remove(name);

    if (removed) revoked();

    return removed;
  },
  setChat: (id: string, conversationId: ConversationId) =>
    rows.update(id, { conversationId: Number(conversationId) }),
});

export const createMcpTokens = (
  rows: McpClientRows,
  { now = Date.now, revoked = () => {} }: TokenOptions = {},
) => {
  const chats = new Map<string, ConversationId>();
  const hashes = new Map<ConversationId, string>();

  const forget = (tokenHash: string) => {
    const conversationId = chats.get(tokenHash);

    chats.delete(tokenHash);

    if (conversationId !== undefined && hashes.get(conversationId) === tokenHash) {
      hashes.delete(conversationId);
    }
  };

  return {
    openChat: (conversationId: ConversationId) => {
      const known = hashes.get(conversationId);

      if (known) forget(known);

      const token = mint();

      chats.set(hashKey(token), conversationId);
      hashes.set(conversationId, hashKey(token));

      return token;
    },
    closeChat: (token: string) => forget(hashKey(token)),
    closeChats: () => {
      chats.clear();
      hashes.clear();
    },
    identify: async (token: string | undefined): Promise<McpIdentity | undefined> => {
      if (!token?.startsWith(MCP_TOKEN_PREFIX)) return undefined;

      const tokenHash = hashKey(token);
      const conversationId = chats.get(tokenHash);

      if (conversationId !== undefined) return { kind: 'chat', conversationId, tier: CHAT_TIER };

      const client = await rows.byHash(tokenHash);

      if (!client) return undefined;

      if (now() - (client.lastUsedAt?.getTime() ?? 0) > USED_EVERY_MS) {
        await rows.update(client.id, { lastUsedAt: new Date(now()) });
      }

      return { kind: 'client', client, tier: client.tier };
    },
    clients: mcpClients(rows, { now, revoked }),
  };
};

export type McpTokens = ReturnType<typeof createMcpTokens>;
