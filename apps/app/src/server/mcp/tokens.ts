import { createHash, randomBytes, randomUUID } from 'node:crypto';

import type { ConversationId } from '@earendil-works/pi-durable';
import { type CreatedMcpClient, MCP_TOKEN_PREFIX, type McpClient } from '@visor/shared/agent-mcp';
import { RequestError } from '@visor/shared/responses';
import type { McpTier } from '@visor/shared/tool-catalog';

import type { McpClientRow, McpClientRows } from './client-rows';

/** Who a token says is calling: an Antigravity turn's own chat, or a client the owner let in. */
export type McpIdentity =
  | { kind: 'chat'; conversationId: ConversationId; tier: McpTier }
  | { kind: 'client'; client: McpClientRow; tier: McpTier };

const mint = () => `${MCP_TOKEN_PREFIX}${randomBytes(32).toString('base64url')}`;

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

const BEARER = /^Bearer (\S+)$/;

export const bearerToken = (request: Request) =>
  BEARER.exec(request.headers.get('authorization') ?? '')?.[1];

// A chat's own tool set is what holds its turn, so its token asks for nothing less.
const CHAT_TIER: McpTier = 'automation';

// How stale a client's last-used time gets before a call writes it again.
const USED_EVERY_MS = 60_000;

const shown = ({ id, name, tier, createdAt, lastUsedAt }: McpClientRow): McpClient => ({
  id,
  name,
  tier,
  createdAt: createdAt.getTime(),
  ...(lastUsedAt ? { lastUsedAt: lastUsedAt.getTime() } : {}),
});

export const createMcpTokens = (rows: McpClientRows, now: () => number = Date.now) => {
  const chats = new Map<string, ConversationId>();
  const hashes = new Map<ConversationId, string>();

  const forget = (tokenHash: string) => {
    const conversationId = chats.get(tokenHash);

    chats.delete(tokenHash);

    if (conversationId !== undefined && hashes.get(conversationId) === tokenHash)
      hashes.delete(conversationId);
  };

  return {
    /** A token that acts only in this chat, replacing the one it had. */
    openChat: (conversationId: ConversationId) => {
      const known = hashes.get(conversationId);

      if (known) forget(known);

      const token = mint();

      chats.set(hash(token), conversationId);
      hashes.set(conversationId, hash(token));

      return token;
    },
    /** Takes back this one token, and never the newer one its chat has since been handed. */
    closeChat: (token: string) => forget(hash(token)),
    closeChats: () => {
      chats.clear();
      hashes.clear();
    },
    identify: async (token: string | undefined): Promise<McpIdentity | undefined> => {
      if (!token?.startsWith(MCP_TOKEN_PREFIX)) return undefined;

      const tokenHash = hash(token);
      const conversationId = chats.get(tokenHash);

      if (conversationId !== undefined) return { kind: 'chat', conversationId, tier: CHAT_TIER };

      const client = await rows.byHash(tokenHash);

      if (!client) return undefined;

      if (now() - (client.lastUsedAt?.getTime() ?? 0) > USED_EVERY_MS)
        await rows.update(client.id, { lastUsedAt: new Date(now()) });

      return { kind: 'client', client, tier: client.tier };
    },
    clients: {
      list: async () => (await rows.all()).map(shown),
      create: async ({
        name,
        tier,
      }: Pick<McpClient, 'name' | 'tier'>): Promise<CreatedMcpClient> => {
        const token = mint();

        const row: McpClientRow = {
          id: randomUUID(),
          name,
          tokenHash: hash(token),
          tier,
          conversationId: null,
          createdAt: new Date(now()),
          lastUsedAt: null,
        };

        if (!(await rows.insert(row)))
          throw new RequestError('invalid-request', `An MCP client named ${name} already exists.`);

        return { client: shown(row), token };
      },
      revoke: (name: string) => rows.remove(name),
      setChat: (id: string, conversationId: ConversationId) =>
        rows.update(id, { conversationId: Number(conversationId) }),
    },
  };
};

export type McpTokens = ReturnType<typeof createMcpTokens>;
