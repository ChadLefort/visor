import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { LINK_CHATS_PATH, LINK_RUN_EXEC_PATH, LINK_RUN_PATH } from '@visor/shared/link/link';
import { RequestError } from '@visor/shared/responses';
import { eventually } from '@visor/testing/eventually.fixture';
import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';
import type { LinkedRunBundleRequest } from '~/server/orchestration/linked-runs';
import type { FetchBundle } from '~/server/orchestration/run-bundle';
import type { OutsideWork } from '~/server/vm-outside/outside';
import { outsideFixture } from '~/server/vm-outside/outside.fixture';
import type { VmTickets } from '~/server/vm-tickets/tickets';
import type { Guest } from '~/server/vm-visors/guest';
import { createGuestRoutes } from '~/server/vm-visors/guest-route';
import type { ForHost } from '~/server/vm-visors/guest-route';

import { createAskAnswers } from './answer-asks';
import { createAsks } from './asks';
import { carriedAs } from './carried';
import type { Passed, PassedRun, PassedStore } from './passed';
import { standInFor } from './stand-in';

const VM = '/work/shop';
const REPOSITORY = 'github.com/acme/shop';
const TOWER = { url: 'https://tower.example.test', name: 'Tower' };
const folders: string[] = [];

afterEach(async () => {
  for (const folder of folders.splice(0)) await rm(folder, { recursive: true, force: true });
});

const passedExec = (exec: string): Passed => ({
  kind: 'exec',
  request: {
    action: 'start',
    origin: 'PROJ-1',
    exec,
    repository: REPOSITORY,
    command: 'ls',
    minutes: 5,
  },
  vm: VM,
  caller: TOWER,
  at: Date.now(),
  state: 'sent',
  messages: [],
});

const passedMove = (run: string, state: Passed['state'] = 'sent'): PassedRun => ({
  kind: 'run',
  request: {
    action: 'start',
    origin: 'PROJ-1',
    run,
    summary: 'Split it',
    path: '/',
    title: 'API part',
    brief: 'Change the API.',
    repository: REPOSITORY,
    carry: { branch: `PROJ-1-${run}`, from: 'line-1' },
  },
  vm: VM,
  caller: TOWER,
  at: Date.now(),
  state,
  messages: [],
});

const world = async (
  fetchBundle: FetchBundle,
  {
    waitMs,
    answer,
    tickets = () => Promise.reject(new Error('No ticket is asked about here.')),
  }: { waitMs?: number; answer?: OutsideWork['answer']; tickets?: VmTickets['answer'] } = {},
) => {
  const temp = await mkdtemp(join(tmpdir(), 'visor-vm-asks-'));
  const passed: Record<string, Passed> = { one: passedExec('one'), two: passedExec('two') };
  const asks = createAsks(waitMs ? { waitMs } : {});

  folders.push(temp);

  let looked = 0;

  const store = {
    all: async () => {
      looked += 1;

      return passed;
    },
    change: async (id: string, change: (current: Passed) => void) => {
      const current = passed[id];

      if (current) change(current);
    },
  } as PassedStore;

  const routes = new Hono<ApiEnv>().route('/api', createGuestRoutes({ asks } as ForHost));
  const guest = { request: async (path, init) => routes.request(path, init) } as Guest;

  const hear = createAskAnswers({
    store,
    fetchBundle,
    outside: () => ({ ...outsideFixture(), ...(answer ? { answer } : {}) }),
    tickets: () => ({ answer: tickets }),
    temp,
    retryMs: 5,
  });

  const { caller, origin } = standInFor(VM, TOWER, 'PROJ-1');

  const wants = (exec: string, url = caller.url) => {
    const dest = join(temp, `${exec}.bundle`);
    const request = { origin, run: exec, exec: true as const, repository: REPOSITORY, have: [] };

    return asks.fetchBundle(url, request, dest).then(
      async (sent) => (sent ? await Bun.file(dest).text() : 'empty'),
      (error: unknown) => (error instanceof Error ? error.message : ''),
    );
  };

  return { passed, asks, wants, guest, looks: () => looked, hear: (by = guest) => hear(VM, by) };
};

const sending =
  (text: string): FetchBundle =>
  async (_url, _request, dest) => {
    await Bun.write(dest, text);

    return true;
  };

test('a VM gets only the files of work passed into it, and one refusal doesn’t hold up the next', async () => {
  const asked: { url: string; origin: string; run: string }[] = [];

  const { wants, hear } = await world(async (url, request, dest) => {
    asked.push({ url, origin: request.origin, run: request.run });

    return sending('files')(url, request, dest);
  });

  const strange = wants('another-run');
  const forged = wants('one', TOWER.url);
  const mine = wants('two');

  hear();
  expect(await strange).toContain('isn’t work Visor passed into this VM');
  expect(await forged).toContain('isn’t work Visor passed into this VM');
  expect(await mine).toBe('files');
  expect(asked).toEqual([{ url: TOWER.url, origin: 'PROJ-1', run: 'two' }]);
});

test('a bundle still on its way when the VM connects again goes in over the new connection', async () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  let fetching = false;

  const { wants, hear, guest } = await world(async (url, request, dest) => {
    fetching = true;
    await promise;

    return sending('files')(url, request, dest);
  });

  let closed = false;

  const old = {
    request: async (path, init) => {
      if (closed) throw new RequestError('unavailable', 'The VM’s connection closed.');

      return guest.request(path, init);
    },
  } as Guest;

  const bundle = wants('one');

  hear(old);
  await eventually(() => fetching);
  closed = true;
  hear();
  resolve();
  expect(await bundle).toBe('files');
});

test('an ask that failed over a closed connection is sent again over the new one', async () => {
  const { wants, hear, guest } = await world(sending('files'));
  let failed = false;

  const old = {
    request: async (path, init) => {
      if (init?.method !== 'POST') return guest.request(path, init);

      failed = true;
      hear();
      throw new RequestError('unavailable', 'The VM’s connection closed.');
    },
  } as Guest;

  const bundle = wants('one');

  hear(old);
  expect(await bundle).toBe('files');
  expect(failed).toBe(true);
});

test('one command’s files are fetched one at a time, and a VM only so many at once', async () => {
  const now = new Map<string, number>();
  const { promise, resolve } = Promise.withResolvers<void>();
  let most = 0;
  let mostOfOne = 0;

  const { wants, hear, passed } = await world(async (url, request, dest) => {
    now.set(request.run, (now.get(request.run) ?? 0) + 1);
    mostOfOne = Math.max(mostOfOne, now.get(request.run) ?? 0);
    most = Math.max(
      most,
      [...now.values()].reduce((sum, each) => sum + each, 0),
    );

    await promise;

    const sent = await sending('files')(url, request, dest);

    now.set(request.run, (now.get(request.run) ?? 0) - 1);

    return sent;
  });

  const names = Array.from({ length: 12 }, (_, index) => `command-${index}`);

  for (const name of names) passed[name] = passedExec(name);

  const bundles = [...names, ...names].map((name) => wants(name));

  hear();
  await eventually(() => most === 8);
  resolve();
  expect(await Promise.all(bundles)).toEqual(bundles.map(() => 'files'));
  expect(mostOfOne).toBe(1);
  expect(most).toBe(8);
});

test('an older answer that lands late doesn’t leave the next file waiting', async () => {
  const older = Promise.withResolvers<void>();
  const files = Promise.withResolvers<void>();
  let fetching = false;

  const { wants, hear, guest, looks } = await world(async (url, request, dest) => {
    fetching = true;
    await files.promise;

    return sending('files')(url, request, dest);
  });

  let read = false;

  const slow = {
    request: async (path, init) => {
      const answer = await guest.request(path, init);

      read = true;
      await older.promise;

      return answer;
    },
  } as Guest;

  const first = wants('one');

  hear(slow);
  await eventually(() => read);

  const second = wants('one');

  hear();
  await eventually(() => fetching);
  older.resolve();
  await eventually(() => looks() === 2);
  files.resolve();
  expect(await Promise.all([first, second])).toEqual(['files', 'files']);
});

test('a caller that’s away is asked again, and one with nothing to send says so', async () => {
  let tries = 0;

  const { wants, hear } = await world(async () => {
    tries += 1;

    if (tries < 3) throw new RequestError('unavailable', 'Tower didn’t answer.');

    return false;
  });

  const bundle = wants('one');

  hear();
  expect(await bundle).toBe('empty');
  expect(tries).toBe(3);
});

test('a caller’s refusal ends the wait, with its words kept out of the VM', async () => {
  const { wants, hear, passed } = await world(async () => {
    throw new RequestError('invalid-request', 'Tower has no such run.');
  });

  const bundle = wants('one');

  hear();
  expect(await bundle).not.toContain('Tower');
  expect(passed.one?.unsent).toBe('Tower has no such run.');
});

test('what’s still open is announced again to whoever connects', async () => {
  const { asks, wants, hear } = await world(sending('files'));
  const told: string[] = [];
  const leave = asks.watch(() => told.push('before'));
  const bundle = wants('one');

  leave();
  asks.watch(() => {
    told.push('after');
    hear();
  });
  expect(await bundle).toBe('files');
  expect(told).toEqual(['before', 'after']);
  await eventually(() => asks.open().length === 0);
});

test('an ask nobody answers ends, so the work can try again', async () => {
  const { wants } = await world(sending('files'), { waitMs: 5 });

  expect(await wants('one')).toContain('in time');
});

test('a run moved into the VM again gets its own branch, not an earlier move’s', async () => {
  const asked: LinkedRunBundleRequest[] = [];

  const { asks, hear, passed } = await world(async (url, request, dest) => {
    asked.push(request);

    return sending(`# v2 git bundle\n${'a'.repeat(40)} refs/heads/PROJ-1-again\n\nPACK`)(
      url,
      request,
      dest,
    );
  });

  const again = passedMove('again');
  const branch = carriedAs(again.request);
  const { caller, origin } = standInFor(VM, TOWER, 'PROJ-1');
  const dest = join(folders.at(-1) ?? '', 'again.bundle');

  passed.stopped = passedMove('stopped', 'stopped');
  passed.earlier = passedMove('earlier');
  passed.again = again;

  const sent = asks.fetchBundle(
    caller.url,
    { origin, run: 'line-1', repository: REPOSITORY, branch },
    dest,
  );

  hear();
  expect(await sent).toBe(true);
  expect(await Bun.file(dest).text()).toContain(`refs/heads/${branch}\n`);
  expect(asked).toEqual([{ origin: 'PROJ-1', run: 'line-1', repository: REPOSITORY }]);
});

test('a stop or a release goes ahead of calls that are still waiting', async () => {
  const held = Promise.withResolvers<void>();
  let started = 0;

  const { asks, hear } = await world(sending('unused'), {
    answer: async (_vm, { place }) => {
      if (place === 'asleep') {
        started += 1;
        await held.promise;
      }

      return { answer: { place } };
    },
  });

  const waiting = Array.from({ length: 9 }, () =>
    asks.call({ place: 'asleep', path: LINK_RUN_PATH, body: { action: 'start' } }),
  );

  hear();
  await eventually(() => started === 8);

  const ends = [
    asks.call({ place: 'one', path: LINK_RUN_PATH, body: { action: 'stop' } }),
    asks.call({ place: 'two', path: LINK_RUN_PATH, body: { action: 'release' } }),
    asks.call({ place: 'three', path: LINK_RUN_EXEC_PATH, body: { action: 'stop' } }),
  ];

  hear();
  expect(await Promise.all(ends)).toEqual([{ place: 'one' }, { place: 'two' }, { place: 'three' }]);
  held.resolve();
  await Promise.all(waiting);
});

test('a VM’s calls are answered a few at a time, and none of them holds up the rest for good', async () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  const started: string[] = [];
  let open = 0;
  let most = 0;

  const { asks, hear } = await world(sending('unused'), {
    answer: async (_vm, { place }) => {
      started.push(place);
      open += 1;
      most = Math.max(most, open);
      await promise;
      open -= 1;

      return { answer: { place } };
    },
  });

  const places = Array.from({ length: 20 }, (_, index) => `place-${index}`);
  const calls = places.map((place) => asks.call({ place, path: LINK_CHATS_PATH, body: {} }));

  hear();
  await eventually(() => started.length === 8);
  hear();
  resolve();
  expect(await Promise.all(calls)).toEqual(places.map((place) => ({ place })));
  expect(started.toSorted()).toEqual(places.toSorted());
  expect(most).toBe(8);
});

const MOVE = { key: 'PROJ-1', issue: 'PROJ-1', to: 'Done' };

const move = (asks: ReturnType<typeof createAsks>, ask = MOVE) =>
  asks.ticket('move', ask).catch((error: unknown) => (error instanceof Error ? error.message : ''));

test('a ticket asks its owner’s computer, which answers, refuses or couldn’t', async () => {
  const answers: VmTickets['answer'][] = [
    async (vm, ask) => ({ status: `${vm} ${ask.action}` }),
    () => Promise.reject(new RequestError('invalid-request', 'Not that status.')),
    () => Promise.reject(new Error('ghp_secret in /Users/owner')),
    async () => ({ log: 'Not what was asked for.' }),
  ];

  const { asks, hear } = await world(sending(''), {
    tickets: (...asked) => answers.shift()?.(...asked) ?? Promise.reject(new Error('No more.')),
  });

  asks.watch(() => hear());

  expect(await move(asks)).toEqual({ status: `${VM} move` });
  expect(await move(asks)).toBe('Not that status.');
  expect(await move(asks)).toBe('Visor on the owner’s computer couldn’t do that. Try again later.');
  expect(await move(asks)).toContain('expected');
});

test('one ticket’s asks go one after another, while another ticket’s don’t wait', async () => {
  const gate = Promise.withResolvers<void>();
  const begun: string[] = [];

  const { asks, hear } = await world(sending(''), {
    tickets: async (_vm, { key }) => {
      begun.push(key);
      await gate.promise;

      return { status: 'Done' };
    },
  });

  asks.watch(() => hear());

  const moving = [move(asks), move(asks), move(asks, { ...MOVE, key: 'PROJ-2' })];

  await eventually(() => begun.includes('PROJ-2'));
  expect(begun.toSorted()).toEqual(['PROJ-1', 'PROJ-2']);

  gate.resolve();
  await Promise.all(moving);
  expect(begun).toHaveLength(3);
});
