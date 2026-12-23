import { randomUUID } from 'node:crypto';

import { LINK_EXTENSION_CONTROL_LIST } from '@visor/shared/browser/browser-extension-control';
import {
  BackendActionSchema,
  LINK_BACKEND_PATH,
  LINK_CHAT_PATH,
  LINK_CHATS_PATH,
  LINK_NOW_PATH,
  LINK_REPORT_PATH,
  LinkedChatRequestSchema,
  LinkedChatsRequestSchema,
} from '@visor/shared/link/link';
import type { LinkedChat } from '@visor/shared/link/link';

import { createSecretRows } from '~/server/database/secret-rows';
import type { SecretRows } from '~/server/database/secret-rows';
import { savedConfig } from '~/server/link/config';
import type { LinkConfig } from '~/server/link/config';
import { sealGroup } from '~/server/link/group-document';
import { newSigningKeys, signedHeaders } from '~/server/link/signing';

const SELF = 'https://chell.aperture.example';
export const PEER = { url: 'https://visor-glados.local:3141', name: 'GLaDOS' };
const SELF_KEYS = newSigningKeys();
const PEER_KEYS = newSigningKeys();
const REPORT_DELAY = 4000;
const RESTART_DELAY = 3000;

const linkTo = (peerName: string): LinkConfig => ({
  self: SELF,
  signing: SELF_KEYS,
  group: sealGroup(SELF_KEYS, {
    master: SELF,
    members: [
      { url: SELF, name: 'Chell’s MacBook', key: SELF_KEYS.publicKey },
      { url: PEER.url, name: peerName, key: PEER_KEYS.publicKey },
    ],
    version: 1,
    handoffs: [],
  }),
  shared: {},
  invites: [],
});

const REPORT = [
  'Migration audit on staging: **12 migrations, all applied, nothing pending.**',
  '',
  '- Two add columns without a default; both tables are small, so they are safe.',
  '- One drops an index that the test subject report still uses. Worth a follow-up.',
].join('\n');

export const demoLinkedSecrets = (
  store: Parameters<typeof createSecretRows>[0],
  peerName: string,
): SecretRows => {
  const rows = createSecretRows(store);
  let link: unknown = savedConfig(linkTo(peerName));

  return (name) =>
    name === 'link'
      ? {
          read: async () => structuredClone(link),
          write: async (value) => {
            link = structuredClone(value);
          },
        }
      : rows(name);
};

const chats = new Map<string, LinkedChat & { updatedAt: string }>();

const handOff = async (request: Request, origin: string) => {
  const asked = LinkedChatRequestSchema.parse(await request.json());

  const kept = asked.continue ? chats.get(asked.continue) : undefined;

  const chat = kept
    ? { key: kept.key, summary: kept.summary }
    : { key: `chat-${randomUUID()}`, summary: asked.prompt.split('\n')[0] ?? 'Hand-off' };

  chats.set(chat.key, { ...chat, updatedAt: new Date().toISOString() });

  setTimeout(() => {
    const body = JSON.stringify({
      origin: asked.origin.key,
      chat,
      state: `done:${randomUUID()}`,
      report: REPORT,
    });

    void fetch(`${origin}${LINK_REPORT_PATH}`, {
      method: 'POST',
      headers: {
        // Signed for the address the demo's Visor knows itself by, wherever it's served from.
        ...signedHeaders(
          { self: PEER.url, signing: PEER_KEYS },
          { method: 'POST', origin: SELF, path: LINK_REPORT_PATH, body },
          Date.now(),
        ),
        'Content-Type': 'application/json',
        // The demo's development server refuses a write that names no Origin, which a real peer's
        // server-to-server call to a built backend never meets.
        Origin: origin,
      },
      body,
    }).catch(() => {});
  }, REPORT_DELAY);

  return Response.json(chat);
};

const gladosBackend = () => {
  let boot = { bootId: randomUUID(), restarting: false };

  return async (request: Request) => {
    const { action, bootId } = BackendActionSchema.parse(await request.json());

    if (action === 'restart') {
      if (bootId !== boot.bootId || boot.restarting) {
        return Response.json(
          { error: 'This backend has changed. Refresh before restarting it.' },
          { status: 400 },
        );
      }

      boot = { ...boot, restarting: true };
      setTimeout(() => {
        boot = { bootId: randomUUID(), restarting: false };
      }, RESTART_DELAY);
    }

    return Response.json({ ...boot, available: true });
  };
};

export const answerAsGlados = (origin: string): typeof fetch => {
  const backend = gladosBackend();

  const demoFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);

    if (!request.url.startsWith(`${PEER.url}/`)) return fetch(input, init);

    const { pathname } = new URL(request.url);

    if (pathname === LINK_CHAT_PATH) return handOff(request, origin);

    if (pathname === LINK_CHATS_PATH) {
      const { keys } = LinkedChatsRequestSchema.parse(await request.json());

      return Response.json({
        chats: keys.flatMap((key) => {
          const chat = chats.get(key);

          return chat ? [{ ...chat, status: 'waiting', model: 'anthropic/claude-opus-5-6' }] : [];
        }),
      });
    }

    if (pathname === LINK_NOW_PATH) return Response.json({ items: [] });

    if (pathname === LINK_BACKEND_PATH) return backend(request);

    if (pathname === LINK_EXTENSION_CONTROL_LIST) return Response.json({ grants: [] });

    return Response.json({ error: 'GLaDOS is busy.' }, { status: 503 });
  };

  return Object.assign(demoFetch, { preconnect: fetch.preconnect });
};
