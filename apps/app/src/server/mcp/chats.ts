import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ConversationId, Harness } from '@earendil-works/pi-durable';

import type { OwnerPrincipal } from '@/server/auth/principal';
import { ItemDoc } from '@/server/workflow/documents';
import type { Engine } from '@/server/workflow/engine';

import type { McpIdentity, McpTokens } from './tokens';

type Dependencies = {
  engine: () => Pick<Engine, 'admit' | 'conversationFor'>;
  harness: () => Pick<Harness, 'snapshot'>;
  clients: Pick<McpTokens['clients'], 'setChat'>;
  owner?: OwnerPrincipal;
};

/**
 * The chat a caller's tools act in, which only its token decides: an Antigravity turn's own chat,
 * or the one chat a client has, made on its first call and again if the owner removed it.
 */
export const createMcpChats =
  ({ engine, harness, clients, owner }: Dependencies) =>
  async (identity: McpIdentity): Promise<ConversationId> => {
    if (identity.kind === 'chat') return identity.conversationId;

    const { id, name, conversationId } = identity.client;
    const known = conversationId === null ? undefined : (conversationId as ConversationId);

    if (known && (await harness().snapshot(ItemDoc, known, BACKGROUND_CONTEXT))?.item) return known;

    if (!owner) throw new Error('Sign in to Visor to use its tools.');

    const key = `mcp-${id}`;

    await engine().admit(
      { key, source: 'local', kind: 'chat', summary: name, description: '', quiet: true },
      owner,
    );

    const chat = (await engine().conversationFor(key)).id;

    await clients.setChat(id, chat);

    return chat;
  };
