import { randomUUID } from 'node:crypto';

import { LINK_EXTENSION_CONTROL_LIST } from '@visor/shared/browser/browser-extension-control';
import {
  BackendActionSchema,
  LINK_BACKEND_PATH,
  LINK_CHANGED_PATH,
  LINK_CHAT_PATH,
  LINK_CHATS_PATH,
  LINK_NOW_PATH,
  LINK_REPORT_PATH,
  LINK_USAGE_PATH,
  LinkedChatRequestSchema,
  LinkedChatsRequestSchema,
} from '@visor/shared/link/link';
import type { LinkedChat } from '@visor/shared/link/link';

import type { SecretRows } from '~/server/database/secret-rows';
import { savedConfig } from '~/server/link/config';
import type { LinkConfig } from '~/server/link/config';
import { sealGroup } from '~/server/link/group-document';
import { newSigningKeys, signedHeaders } from '~/server/link/signing';

import { linkedMachineUsage } from './usage-history';

export type Machine = { url: string; name: string };

const SELF = 'https://chell.aperture.example';
export const PEER: Machine = { url: 'https://visor-glados.local:3141', name: 'GLaDOS' };
export const MAC_MINI: Machine = { ...PEER, name: 'mac-mini' };
export const DEVBOX: Machine = { url: 'https://visor-devbox.local:3141', name: 'devbox' };
const SELF_KEYS = newSigningKeys();
const PEER_KEYS = newSigningKeys();
const DEVBOX_KEYS = newSigningKeys();
const REPORT_DELAY = 4000;
const RESTART_DELAY = 3000;

const keysOf = (url: string) => (url === DEVBOX.url ? DEVBOX_KEYS : PEER_KEYS);

const linkTo = (machines: readonly Machine[]): LinkConfig => ({
  self: SELF,
  signing: SELF_KEYS,
  group: sealGroup(SELF_KEYS, {
    master: SELF,
    members: [
      { url: SELF, name: 'Chell’s MacBook', key: SELF_KEYS.publicKey },
      ...machines.map((machine) => ({ ...machine, key: keysOf(machine.url).publicKey })),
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

export type HandOffReport = { asked: RegExp; report: string };

export const demoLinkedSecrets = (rows: SecretRows, machines: readonly Machine[]): SecretRows => {
  let link: unknown = savedConfig(linkTo(machines));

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

const callAs = (
  url: string,
  origin: string,
  path: typeof LINK_REPORT_PATH | typeof LINK_CHANGED_PATH,
  body: string,
) =>
  void fetch(`${origin}${path}`, {
    method: 'POST',
    headers: {
      ...signedHeaders(
        { self: url, signing: keysOf(url) },
        { method: 'POST', origin: SELF, path, body },
        Date.now(),
      ),
      'Content-Type': 'application/json',
      // The demo's development server refuses a write that names no Origin, which a real peer's
      // server-to-server call to a built backend never meets.
      Origin: origin,
    },
    body,
  }).catch(() => {});

export const tellChanged = (url: string, origin: string) =>
  callAs(url, origin, LINK_CHANGED_PATH, '{}');

const chats = new Map<string, LinkedChat & { updatedAt: string }>();

const handOff = async (request: Request, origin: string, reports: readonly HandOffReport[]) => {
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
      report: reports.find((item) => item.asked.test(asked.prompt))?.report ?? REPORT,
    });

    callAs(PEER.url, origin, LINK_REPORT_PATH, body);
  }, REPORT_DELAY);

  return Response.json(chat);
};

const machineBackend = () => {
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

    return Response.json({ ...boot, available: true, update: { state: 'by-hand' } });
  };
};

export type LinkedWork = {
  answer: (url: string, pathname: string, request: Request) => Promise<Response | undefined>;
  standings: (url: string) => Record<string, string>;
};

export const answerAsMachines = (
  origin: string,
  { work, reports = [] }: { work?: LinkedWork; reports?: readonly HandOffReport[] } = {},
): typeof fetch => {
  const backends = new Map([PEER, DEVBOX].map(({ url }) => [url, machineBackend()]));

  const demoFetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);

    const { origin: machine, pathname } = new URL(request.url);
    const backend = backends.get(machine);

    if (!backend) return fetch(input, init);

    const worked = await work?.answer(machine, pathname, request);

    if (worked) return worked;

    if (pathname === LINK_CHAT_PATH && machine === PEER.url) {
      return handOff(request, origin, reports);
    }

    if (pathname === LINK_CHATS_PATH) {
      const { keys } = LinkedChatsRequestSchema.parse(await request.json());

      return Response.json({
        chats: keys.flatMap((key) => {
          const chat = chats.get(key);

          return chat ? [{ ...chat, status: 'waiting', model: 'anthropic/claude-opus-5-6' }] : [];
        }),
      });
    }

    if (pathname === LINK_USAGE_PATH) return Response.json(linkedMachineUsage());

    if (pathname === LINK_NOW_PATH) {
      return Response.json({ items: [], standings: work?.standings(machine) ?? {} });
    }

    if (pathname === LINK_BACKEND_PATH) return backend(request);

    if (pathname === LINK_EXTENSION_CONTROL_LIST) return Response.json({ grants: [] });

    return Response.json({ error: 'That machine is busy.' }, { status: 503 });
  };

  return Object.assign(demoFetch, { preconnect: fetch.preconnect });
};
