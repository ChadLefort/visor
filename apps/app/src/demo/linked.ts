import { randomUUID } from 'node:crypto';

import { LINK_EXTENSION_CONTROL_LIST } from '@visor/shared/browser-extension-control';
import {
  LINK_CHAT_PATH,
  LINK_CHATS_PATH,
  LINK_INSTANCE_HEADER,
  LINK_REPORT_PATH,
  type LinkedChat,
  LinkedChatRequestSchema,
  LinkedChatsRequestSchema,
} from '@visor/shared/link';

import { hashKey } from '@/server/auth/key-hash';
import { createSecretRows, type SecretRows } from '@/server/database/secret-rows';
import { type LinkConfig, newKey } from '@/server/link/config';

// The demo's Visor is linked to one more, GLaDOS, a lab machine that exists only as answers here:
// it takes the chats handed to it and reports back a few seconds later, so a hand-off shows its
// whole round trip without a second instance.

const SELF = 'https://chell.aperture.example';
/** GLaDOS, which the linked demo is linked to and every demo finds sharing nearby. */
export const PEER = { url: 'https://glados.aperture.example', name: 'GLaDOS' };
const SELF_KEY = newKey();
const PEER_KEY = newKey();
const REPORT_DELAY = 4_000;

const LINK: LinkConfig = {
  self: SELF,
  key: SELF_KEY,
  group: {
    master: SELF,
    members: [
      { url: SELF, name: 'Chell’s MacBook', keyHash: hashKey(SELF_KEY) },
      { url: PEER.url, name: PEER.name, keyHash: hashKey(PEER_KEY) },
    ],
    at: 1,
  },
  shared: {},
  invites: [],
};

// What GLaDOS's chat answers, whatever it was asked: the demo has one hand-off to show.
const REPORT = [
  'Migration audit on staging: **12 migrations, all applied, nothing pending.**',
  '',
  '- Two add columns without a default; both tables are small, so they are safe.',
  '- One drops an index that the test subject report still uses. Worth a follow-up.',
].join('\n');

/** The profile's secrets, with the link to GLaDOS in place of the profile's own. */
export const demoLinkedSecrets = (store: Parameters<typeof createSecretRows>[0]): SecretRows => {
  const rows = createSecretRows(store);
  let link: unknown = LINK;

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

// The chats GLaDOS took, by key, and when each last answered.
const chats = new Map<string, LinkedChat & { updatedAt: string }>();

// GLaDOS starts the chat, or carries on one it has, then reports back to the demo as a linked
// instance would.
const handOff = async (request: Request, origin: string) => {
  const asked = LinkedChatRequestSchema.parse(await request.json());

  const kept = asked.continue ? chats.get(asked.continue) : undefined;

  const chat = kept
    ? { key: kept.key, summary: kept.summary }
    : { key: `chat-${randomUUID()}`, summary: asked.prompt.split('\n')[0] ?? 'Hand-off' };

  chats.set(chat.key, { ...chat, updatedAt: new Date().toISOString() });

  setTimeout(() => {
    void fetch(`${origin}${LINK_REPORT_PATH}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${PEER_KEY}`,
        [LINK_INSTANCE_HEADER]: PEER.url,
        'Content-Type': 'application/json',
        // The demo's development server refuses a write that names no Origin, which a real peer's
        // server-to-server call to a built backend never meets.
        Origin: origin,
      },
      // Each answer is new, so one to a chat carried on lands too.
      body: JSON.stringify({
        origin: asked.origin.key,
        chat,
        state: `done:${randomUUID()}`,
        report: REPORT,
      }),
    }).catch(() => {
      // The demo may be stopping.
    });
  }, REPORT_DELAY);

  return Response.json(chat);
};

/**
 * Answers the backend's calls to GLaDOS in place of the network: it has no browser tabs to share,
 * and its other calls, like syncing settings, get a refusal, as from a machine that's busy.
 */
export const answerAsGlados = (origin: string) => {
  const realFetch = globalThis.fetch;

  const demoFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);

    if (!request.url.startsWith(`${PEER.url}/`)) return realFetch(input, init);

    const { pathname } = new URL(request.url);

    if (pathname === LINK_CHAT_PATH) return handOff(request, origin);

    if (pathname === LINK_CHATS_PATH) {
      const { keys } = LinkedChatsRequestSchema.parse(await request.json());

      return Response.json({
        chats: keys.flatMap((key) => {
          const chat = chats.get(key);

          return chat ? [{ ...chat, status: 'waiting', model: 'anthropic/claude-opus-5-5' }] : [];
        }),
      });
    }

    if (pathname === LINK_EXTENSION_CONTROL_LIST) return Response.json({ grants: [] });

    return Response.json({ error: 'GLaDOS is busy.' }, { status: 503 });
  };

  globalThis.fetch = Object.assign(demoFetch, { preconnect: realFetch.preconnect });
};
