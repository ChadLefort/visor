import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { MemoryStorage } from '@earendil-works/pi-durable';
import type { Storage } from '@earendil-works/pi-durable';
import * as z from 'zod/mini';

import { createAuthFixture } from '~/server/auth/auth.fixture';
import { parseNewChat } from '~/server/chats/actions';
import {
  createFixtureModels,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import type { Config } from '~/server/runtime/config';
import type { ApplicationOptions } from '~/server/runtime/options';
import { createMemorySettings } from '~/server/settings/settings.fixture';
import { BoardDoc } from '~/server/workflow/documents';

import { createApiHandler } from './api/api';

export type Work = {
  storage: Record<string, number>;
  reads: number;
  scans: number;
  rows: number;
  settings: number;
  spawned: string[];
};

const WRITES = new Set(['commit', 'mintId', 'publishing', 'close']);

const PageSchema = z.object({ items: z.array(z.unknown()) });

const countStorage = (storage: Storage = new MemoryStorage()) => {
  let calls: Record<string, number> = {};
  let rows = 0;

  const counted = new Proxy(storage, {
    get(target, property, receiver) {
      const value: unknown = Reflect.get(target, property, receiver);

      if (typeof value !== 'function' || typeof property !== 'string') return value;

      return (...args: unknown[]) => {
        calls[property] = (calls[property] ?? 0) + 1;

        const result: unknown = Reflect.apply(value, target, args);

        if (property.startsWith('scan') && result instanceof Promise) {
          void result.then(
            (page: unknown) => {
              rows += PageSchema.safeParse(page).data?.items.length ?? 0;
            },
            () => {},
          );
        }

        return result;
      };
    },
  });

  return {
    storage: counted,
    take: () => {
      const taken = { calls, rows };

      calls = {};
      rows = 0;

      return taken;
    },
  };
};

const programOf = (command: unknown) => {
  const argv = Array.isArray(command) ? command : (command as { cmd?: unknown[] } | undefined)?.cmd;

  return String(argv?.[0] ?? '')
    .split('/')
    .at(-1);
};

// Every program started through Bun, which `node:child_process` goes through too.
const countSpawns = () => {
  const { spawn, spawnSync } = Bun;
  const spawned: string[] = [];

  Bun.spawn = ((...args: Parameters<typeof spawn>) => {
    spawned.push(programOf(args[0]) ?? '');

    return spawn(...args);
  }) as typeof spawn;
  Bun.spawnSync = ((...args: Parameters<typeof spawnSync>) => {
    spawned.push(programOf(args[0]) ?? '');

    return spawnSync(...args);
  }) as typeof spawnSync;

  return {
    spawned,
    restore: () => {
      Bun.spawn = spawn;
      Bun.spawnSync = spawnSync;
    },
  };
};

type CountedOptions = Partial<Omit<ApplicationOptions, 'config' | 'settings' | 'storage'>> & {
  config: Config;
  storage?: Storage;
};

export const openCountedApplication = async ({ config, storage, ...options }: CountedOptions) => {
  const counter = countStorage(storage);
  const settings = createMemorySettings(config);
  let settingsReads = 0;

  // The application's owner is the one who signs in, as in a profile, so what the dashboard reads
  // for its owner, like todos, is what the session's requests made.
  const owner = await createAuthFixture(config.origin);

  const app = await openFixtureApplication({
    config,
    owner: owner.owner,
    storage: counter.storage,
    settings: {
      ...settings,
      read: () => {
        settingsReads += 1;

        return settings.read();
      },
    },
    modelOptions: createFixtureModels().options,
    jiraReader: async () => [],
    ...options,
  });

  const api = createApiHandler(app, config, owner.auth);
  const host = new URL(config.origin).host;

  const fetchApi = (method: string, path: string, body?: unknown, cookie?: string) =>
    api.fetch(
      new Request(`${config.origin}${path}`, {
        method,
        headers: {
          Host: host,
          Origin: config.origin,
          ...(cookie ? { Cookie: cookie } : {}),
          ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );

  const signedIn = await fetchApi('POST', '/api/auth/sign-in', owner.credentials);
  const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];

  if (!cookie) throw new Error(`The fixture owner could not sign in: ${signedIn.status}.`);

  const request = async (method: string, path: string, body?: unknown) => {
    const response = await fetchApi(method, path, body, cookie);
    const text = await response.text();

    return { status: response.status, bytes: Buffer.byteLength(text), text };
  };

  const work = async <T>(run: () => Promise<T>): Promise<{ result: T; work: Work }> => {
    const spawns = countSpawns();

    counter.take();
    settingsReads = 0;

    try {
      const result = await run();
      const { calls, rows } = counter.take();
      const reads = Object.entries(calls).filter(([method]) => !WRITES.has(method));

      return {
        result,
        work: {
          storage: calls,
          reads: reads.reduce((sum, [, count]) => sum + count, 0),
          scans: (calls.scanEntries ?? 0) + (calls.scanTasks ?? 0),
          rows,
          settings: settingsReads,
          spawned: [...spawns.spawned],
        },
      };
    } finally {
      spawns.restore();
    }
  };

  return {
    app,
    request,
    signedOut: async (method: string, path: string) => (await fetchApi(method, path)).status,
    work,
    close: async () => {
      await api.close();
      await app.close();
      await owner.close();
    },
  };
};

export type CountedApplication = Awaited<ReturnType<typeof openCountedApplication>>;

export const seedChats = async ({ app }: Pick<CountedApplication, 'app'>, count: number) => {
  const keys: string[] = [];

  for (let index = 0; index < count; index += 1) {
    const { key } = await app.chats.createChat(
      parseNewChat({
        content: `Chat ${index}: say what is open in chamber ${index}.`,
        mode: 'folder',
      }),
    );

    await settleChat(app, key);
    keys.push(key);
  }

  return keys;
};

const conversationOf = async ({ app }: Pick<CountedApplication, 'app'>, key: string) => {
  const board = await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT);
  const id = board?.tickets[key];

  if (!id) throw new Error(`No conversation for ${key}.`);

  return id;
};

const NO_COST = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 };

type ToolRun = { text?: string; image?: string; tokens?: number };

export const seedToolCalls = async (
  { app }: Pick<CountedApplication, 'app'>,
  key: string,
  calls: number,
  { text = 'chamber open', image, tokens = 0 }: ToolRun = {},
) => {
  const id = await conversationOf({ app }, key);

  await app.harness.commit(async (tx) => {
    for (let call = 0; call < calls; call += 1) {
      const toolCallId = `fixture-run-${call}`;

      await tx.appendEntry(id, {
        kind: 'fixture.call',
        model: [
          {
            role: 'assistant',
            content: [
              { type: 'toolCall', id: toolCallId, name: 'bash', arguments: { command: 'ls' } },
            ],
            api: 'anthropic-messages',
            provider: 'fixture',
            model: 'fixture',
            usage: {
              input: tokens,
              output: 0,
              cacheRead: 0,
              cacheWrite: 0,
              totalTokens: tokens,
              cost: NO_COST,
            },
            stopReason: 'toolUse',
            timestamp: call,
          },
        ],
      });
      await tx.appendEntry(id, {
        kind: 'fixture.result',
        model: [
          {
            role: 'toolResult',
            toolCallId,
            toolName: 'bash',
            content: [
              { type: 'text', text },
              ...(image ? [{ type: 'image' as const, mimeType: 'image/png', data: image }] : []),
            ],
            isError: false,
            timestamp: call,
          },
        ],
      });
    }
  }, BACKGROUND_CONTEXT);
};

export const seedTurns = async (
  { app }: Pick<CountedApplication, 'app'>,
  key: string,
  turns: number,
) => {
  const id = await conversationOf({ app }, key);

  await app.harness.commit(async (tx) => {
    for (let turn = 0; turn < turns; turn += 1) {
      const callId = `fixture-call-${turn}`;

      await tx.appendEntry(id, {
        kind: 'fixture.turn',
        model: [
          {
            role: 'user',
            content: `Follow-up ${turn}: what about chamber ${turn}?`,
            timestamp: turn,
          },
        ],
      });
      await tx.appendEntry(id, {
        kind: 'fixture.turn',
        model: [
          {
            role: 'toolResult',
            toolCallId: callId,
            toolName: 'read',
            content: [{ type: 'text', text: `chamber ${turn}: open`.repeat(8) }],
            isError: false,
            timestamp: turn,
          },
        ],
      });
    }
  }, BACKGROUND_CONTEXT);
};
