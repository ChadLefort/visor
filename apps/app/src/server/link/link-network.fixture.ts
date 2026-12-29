import type { FrameChatWords } from '@visor/frame-shared/wire/frame';
import {
  LINK_ACCEPT_PATH,
  LINK_BACKEND_PATH,
  LINK_CHANGED_PATH,
  LINK_CLAIM_PATH,
  LINK_FRAME_CHAT_PATH,
  LINK_LINE_PATH,
  LINK_MEMBERSHIP_PATH,
  LINK_NOW_PATH,
  LINK_SYNC_PATH,
} from '@visor/shared/link/link';
import type { LinkedItem, LinkMember } from '@visor/shared/link/link';
import type { NeedsYouItem } from '@visor/shared/needs-you/needs-you';
import {
  PUSH_CLEARED_PATH,
  PUSH_DESK_PATH,
  PUSH_DESKTOP_PATH,
  PUSH_RELAY_PATH,
} from '@visor/shared/notifications/push';
import type { PushDesk } from '@visor/shared/notifications/push';
import { RequestError } from '@visor/shared/responses';

import { createMemorySecretRows } from '~/server/database/secret-rows';
import type { SecretRow } from '~/server/database/secret-rows';

import { parseBackendAction } from './backends';
import type { Field } from './config';
import { parseFrameChatAsk } from './frame-chats';
import type { LinkCaller } from './group-document';
import { quietLinkParts, receivedCall } from './link-state.fixture';
import { createLinkService, parseChange } from './service';
import type { LinkService } from './service';
import { parseExchange } from './trade';
import type { FieldStore } from './trade';

export type LinkedNode = {
  failing?: Set<string>;
  invalid?: Set<string>;
  rejections: number;
  writes: number;
  hold?: Promise<void>;
  url: string;
  row: SecretRow;
  host?: string;
  service: LinkService;
  tick: () => Promise<void>;
  values: Record<string, unknown>;
  instances: LinkMember[];
  online: boolean;
  older?: boolean;
  items: LinkedItem[];
  needs?: NeedsYouItem[];
  chats: Record<string, FrameChatWords>;
  desk?: PushDesk;
  shown?: unknown[];
  told?: boolean;
  cleared?: unknown[];
  relayed?: unknown[];
  reads: number;
  restarts: number;
  updates: number;
  leadsUpdate?: boolean;
  received: { input: string; init?: RequestInit }[];
  badge?: Partial<Pick<LinkMember, 'color' | 'icon'>> & { shortName?: string };
};

const cleanups: (() => void)[] = [];

export const closeLinked = () => {
  for (const close of cleanups.splice(0)) close();
};

const answer = async (route: () => unknown) => {
  try {
    const reply = await route();

    return reply ? Response.json(reply) : Response.json({ error: 'No.' }, { status: 401 });
  } catch (error) {
    return Response.json({ error: (error as Error).message }, { status: 409 });
  }
};

const fetchFrom = (nodes: Map<string, LinkedNode>) =>
  (async (input: string | URL | Request, init?: RequestInit) => {
    const requestUrl =
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;

    const url = new URL(requestUrl);
    const node = nodes.get(url.origin);

    if (node?.hold) {
      await Promise.race([
        node.hold,
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => {
              const reason: unknown = init.signal?.reason;

              reject(reason instanceof Error ? reason : new Error('Aborted'));
            },
            {
              once: true,
            },
          );
        }),
      ]);
    }

    if (!node?.online) throw new TypeError('fetch failed');

    if (url.pathname === LINK_ACCEPT_PATH) {
      return answer(() =>
        node.service.accept(JSON.parse(typeof init?.body === 'string' ? init.body : '')),
      );
    }

    node.received.push({ input: requestUrl, init });

    if (url.pathname === LINK_LINE_PATH || (node.older && url.pathname === LINK_CHANGED_PATH)) {
      return Response.json({ error: 'Endpoint not found.' }, { status: 404 });
    }

    const { caller, body } = receivedCall(node.service, input, init);

    const routes: Record<string, (from: LinkCaller) => unknown> = {
      [LINK_SYNC_PATH]: (from) => node.service.receive(from, parseExchange(body)),
      [LINK_MEMBERSHIP_PATH]: (from) => node.service.change(from, parseChange(body)),
      [LINK_CLAIM_PATH]: () => node.service.claim(),
      [LINK_NOW_PATH]: (from) => node.service.nowFor(from.url),
      [LINK_CHANGED_PATH]: (from) => {
        node.service.heardChange(from.url);

        return { ok: true };
      },
      [LINK_BACKEND_PATH]: () => node.service.backendFor(parseBackendAction(body)),
      [LINK_FRAME_CHAT_PATH]: async () =>
        (await node.service.frameChatFor(parseFrameChatAsk(body))).chat,
      [PUSH_DESK_PATH]: () => node.desk ?? { active: false, visor: false },
      [PUSH_CLEARED_PATH]: () => {
        node.cleared = [...(node.cleared ?? []), body];

        return { ok: true };
      },
      [PUSH_RELAY_PATH]: () => {
        node.relayed = [...(node.relayed ?? []), body];

        return { ok: true };
      },
      [PUSH_DESKTOP_PATH]: () => {
        node.shown = [...(node.shown ?? []), body];

        return { told: node.told ?? false };
      },
    };

    return answer(() => (caller ? routes[url.pathname]?.(caller) : undefined));
  }) as typeof fetch;

export const linkNetwork = () => {
  const nodes = new Map<string, LinkedNode>();
  let clock = 1000;

  const fetcher = fetchFrom(nodes);

  const add = async (
    url: string,
    name: string,
    values: Record<string, unknown> = {},
    profile: Partial<Record<Field, FieldStore>> = {},
  ) => {
    const node = {
      url,
      values: { ...values },
      instances: [],
      online: true,
      items: [],
      chats: {},
      reads: 0,
      rejections: 0,
      writes: 0,
      restarts: 0,
      updates: 0,
      received: [],
      row: createMemorySecretRows()('link'),
    } as unknown as LinkedNode;

    const store = (field: string) => ({
      read: async () => node.values[field],
      write: async (value: unknown) => {
        if (node.failing?.has(field)) throw new Error('The disk is full.');

        if (node.invalid?.has(field)) {
          node.rejections += 1;

          throw new RequestError('invalid-request', 'Not a value this takes.');
        }

        node.writes += 1;

        if (value === null) delete node.values[field];
        else node.values[field] = value;
      },
    });

    const service = createLinkService({
      ...quietLinkParts,
      row: node.row,
      host: async () => node.host,
      fields: {
        name: store('name'),
        keybindings: store('keybindings'),
        password: store('password'),
        appearance: store('appearance'),
        showThinking: store('showThinking'),
        ...profile,
      },
      backendRestart: {
        status: () => ({
          bootId: `${name}-${node.restarts}`,
          available: true,
          restarting: false,
        }),
        request: () => {
          node.restarts += 1;

          return { bootId: `${name}-${node.restarts}`, available: true, restarting: true };
        },
      },
      updater: {
        status: () => ({ state: node.updates ? 'updating' : 'ready' }),
        update: async () => {
          node.updates += 1;
        },
        leads: () => node.leadsUpdate ?? false,
      },
      own: async () => ({ name, ...node.badge }),
      setInstances: async (members) => {
        if (node.failing?.has('instances')) throw new Error('The disk is full.');

        node.instances = members;
      },
      issueClaim: () => `claim-for-${name}`,
      nowItems: async () => {
        node.reads += 1;

        return { items: node.items, ...(node.needs ? { needs: node.needs } : {}) };
      },
      frameChat: async (key) => node.chats[key],
      fetch: fetcher,
      now: () => (clock += 1),
    });

    node.service = service;
    node.tick = async () => {
      await service.trade();

      for (let pass = 0; pass < 3; pass += 1) {
        for (const each of nodes.values()) if (each.online) await each.service.trade();
      }
    };
    cleanups.push(service.close);
    await node.service.start();
    nodes.set(url, node);

    return node;
  };

  return {
    add,
    advance: (ms = 15_000) => {
      clock += ms;
    },
  };
};

export const towerUrl = 'https://visor-tower.example.com';
export const macbookUrl = 'https://pi-macbook.example.com';
export const imacUrl = 'https://pi-imac.example.com';

export const linkedTrio = async () => {
  const net = linkNetwork();
  const tower = await net.add(towerUrl, 'Tower', { name: 'Chell', password: 'hash-1' });

  const macbook = await net.add(macbookUrl, 'MacBook', {
    name: 'Someone else',
    password: 'hash-old',
    keybindings: { 'app.sidebar': ['Mod+b'] },
  });

  const imac = await net.add(imacUrl, 'iMac');

  for (const node of [macbook, imac]) {
    const { code } = await tower.service.invite({ origin: towerUrl });

    await node.service.join({ code, origin: node.url });
  }

  await tower.tick();

  return { tower, macbook, imac, advance: net.advance };
};
