import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ConversationId, Harness } from '@earendil-works/pi-durable';
import { chatIdFromMcpPath } from '@visor/shared/agent-mcp';
import * as z from 'zod';

import type { OwnerPrincipal } from '@/server/auth/principal';
import { ItemDoc } from '@/server/workflow/documents';
import type { Engine } from '@/server/workflow/engine';

import { loadMcpServer } from './agent-mcp';
import type { Clients } from './clients';

const NamedSchema = z.object({
  params: z.object({
    clientInfo: z.optional(z.object({ name: z.string() })),
    _meta: z.optional(z.record(z.string(), z.unknown())),
  }),
});

const InfoSchema = z.object({ name: z.string() });

const clientName = (request: Request, body: unknown, clientInfoMetaKey: string) => {
  for (const message of Array.isArray(body) ? body : [body]) {
    const named = NamedSchema.safeParse(message);

    const info = named.success
      ? InfoSchema.safeParse(named.data.params._meta?.[clientInfoMetaKey])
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

  return async (request: Request | undefined, parsedBody?: unknown) => {
    if (!request) throw new Error('This call came with no request to find its chat from.');

    const id = chatIdFromMcpPath(new URL(request.url).pathname);

    if (id) return scoped(id);

    const known = clients.nameOf(request.headers.get('mcp-session-id'));

    const name =
      known ?? clientName(request, parsedBody, (await loadMcpServer()).CLIENT_INFO_META_KEY);

    return forClient(name);
  };
};
