import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { MemoryStorage, type Storage } from '@earendil-works/pi-durable';

import { createAuthFixture } from '@/server/auth/auth.fixture';
import { parseNewChat } from '@/server/chats/actions';
import {
  createFixtureModels,
  openFixtureApplication,
  settleChat,
} from '@/server/runtime/application.fixture';
import type { Config } from '@/server/runtime/config';
import { type ApplicationOptions } from '@/server/runtime/options';
import { createMemorySettings } from '@/server/settings/settings.fixture';
import { BoardDoc } from '@/server/workflow/documents';

import { createApiHandler } from './api';

/**
 * What a request made the server do, counted rather than timed, so a busy machine can't change it:
 * calls to Pi Durable's storage by method, the rows its scans returned, how often settings were
 * read, and the programs started.
 */
export type Work = {
  storage: Record<string, number>;
  /** Every storage read, of any kind; commits and new ids aren't reads. */
  reads: number;
  /** Scans of entries and tasks, which is how a conversation's history and runs are read. */
  scans: number;
  rows: number;
  settings: number;
  spawned: string[];
};

const WRITES = new Set(['commit', 'mintId', 'publishing', 'close']);

const isPage = (value: unknown): value is { items: unknown[] } =>
  typeof value === 'object' &&
  value !== null &&
  Array.isArray((value as { items?: unknown }).items);

/** Storage that counts every call it passes on, for a test to read with `counter.take()`. */
export const countStorage = (storage: Storage = new MemoryStorage()) => {
  let calls: Record<string, number> = {};
  let rows = 0;

  const counted = new Proxy(storage, {
    get(target, property, receiver) {
      const value: unknown = Reflect.get(target, property, receiver);

      if (typeof value !== 'function' || typeof property !== 'string') return value;

      return (...args: unknown[]) => {
        calls[property] = (calls[property] ?? 0) + 1;

        const result: unknown = Reflect.apply(value, target, args);

        if (property.startsWith('scan') && result instanceof Promise)
          void result.then(
            (page: unknown) => {
              if (isPage(page)) rows += page.items.length;
            },
            () => {
              // The caller hears a failed scan; it returned no rows to count.
            },
          );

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
  /** The storage to count; in memory unless a bench passes the profile's own kind. */
  storage?: Storage;
};

/**
 * A fixture application behind the real API, signed in as its owner, with its storage, settings
 * and subprocesses counted. `work(run)` gives what `run` made the server do.
 */
export const openCountedApplication = async ({ config, storage, ...options }: CountedOptions) => {
  const counter = countStorage(storage);
  const settings = createMemorySettings(config);
  let settingsReads = 0;

  // The application's owner is the one who signs in, as in a profile, so what the dashboard reads
  // for its owner, like to-dos, is what the session's requests made.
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

  const signedIn = await fetchApi('POST', '/api/auth/sign-in/username', owner.credentials);
  const cookie = signedIn.headers.get('set-cookie')?.split(';')[0];

  if (!cookie) throw new Error(`The fixture owner could not sign in: ${signedIn.status}.`);

  /** Answers as the signed-in owner's page would be answered, with the body read to its end. */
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
    /** Answers a request that carries no session. */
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

/** Chats the scripted model has answered, so each has a turn, a finished run and nothing running. */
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

/**
 * Adds `turns` turns to a chat's transcript as stored entries, each the owner's message and a tool
 * result, without running the model for them.
 */
export const seedTurns = async (
  { app }: Pick<CountedApplication, 'app'>,
  key: string,
  turns: number,
) => {
  const board = await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT);
  const id = board?.tickets[key];

  if (!id) throw new Error(`No conversation for ${key}.`);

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
