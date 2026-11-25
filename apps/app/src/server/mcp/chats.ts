import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ConversationId, Harness } from '@earendil-works/pi-durable';
import { CLIENT_INFO_META_KEY } from '@modelcontextprotocol/server';
import { AGENT_MCP_PATH } from '@visor/shared/agent-mcp';
import * as z from 'zod';

import type { OwnerPrincipal } from '@/server/auth/principal';
import { ItemDoc } from '@/server/workflow/documents';
import type { Engine } from '@/server/workflow/engine';

import type { Clients } from './clients';

const SCOPED = new RegExp(`^${AGENT_MCP_PATH}/chats/([^/]+)$`);

const NamedSchema = z.object({
  params: z.object({
    clientInfo: z.optional(z.object({ name: z.string() })),
    _meta: z.optional(z.record(z.string(), z.unknown())),
  }),
});

const InfoSchema = z.object({ name: z.string() });

// What the client calls itself: in its handshake, in each request of the 2026 protocol, or else by
// the program that sends them.
const clientName = async (request: Request) => {
  const body: unknown = await request
    .clone()
    .json()
    .catch(() => undefined);

  for (const message of Array.isArray(body) ? body : [body]) {
    const named = NamedSchema.safeParse(message);

    const info = named.success
      ? InfoSchema.safeParse(named.data.params._meta?.[CLIENT_INFO_META_KEY])
      : undefined;

    const name =
      (named.success && named.data.params.clientInfo?.name) || (info?.success && info.data.name);

    if (name) return name;
  }

  return request.headers.get('user-agent')?.split(/[\s/]/)[0] || 'MCP client';
};

const slug = (name: string) =>
  name
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);

type Dependencies = {
  clients: Clients;
  engine: () => Engine;
  harness: () => Pick<Harness, 'snapshot'>;
  owner?: OwnerPrincipal;
};

/**
 * The chat a request's calls run in: the one its address names, or else one chat Visor keeps for
 * each client, named for it, so the owner sees what outside agents did.
 */
export const createMcpChats = ({ clients, engine, harness, owner }: Dependencies) => {
  const forClients = new Map<string, ConversationId>();

  const scoped = async (id: string) => {
    const chat = Number.parseInt(id, 10) as ConversationId;

    if (!(await harness().snapshot(ItemDoc, chat, BACKGROUND_CONTEXT))?.item)
      throw new Error('No such chat.');

    return chat;
  };

  const forClient = async (name: string) => {
    const key = `mcp-${slug(name) || 'client'}`;
    const known = forClients.get(key);

    if (known) return known;

    if (!owner) throw new Error('Sign in to Visor to use its tools.');

    await engine().admit(
      { key, source: 'local', kind: 'chat', summary: name, description: '', quiet: true },
      owner,
    );

    const { id } = await engine().conversationFor(key);

    forClients.set(key, id);

    return id;
  };

  return async (request: Request | undefined) => {
    if (!request) throw new Error('This call came with no request to find its chat from.');

    const id = SCOPED.exec(new URL(request.url).pathname)?.[1];

    return id
      ? scoped(decodeURIComponent(id))
      : forClient(
          clients.nameOf(request.headers.get('mcp-session-id')) ?? (await clientName(request)),
        );
  };
};
