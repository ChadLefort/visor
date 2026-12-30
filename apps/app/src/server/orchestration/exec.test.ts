import { afterEach, expect, spyOn, test } from 'bun:test';
import { closeSync, constants, openSync, writeSync } from 'node:fs';
import { chmod } from 'node:fs/promises';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { LINK_RUN_BUNDLE_PATH, LINK_RUN_EXEC_PATH } from '@visor/shared/link/link';
import { eventually } from '@visor/testing/eventually.fixture';

import { gitAt } from '~/server/git/repo.fixture';

import { EXEC_KEEP_MS } from './linked-runs';
import type { LinkedRunBundleRequest } from './linked-runs';
import {
  closePeers,
  context,
  holdCheckouts,
  itemOf,
  MAC,
  openMac,
  openTower,
  peers,
  RUN_ON_MAC,
  TOWER,
} from './peer-runs.fixture';

const checkouts = holdCheckouts();

afterEach(closePeers);

test("a command runs on Mac against the conversation's uncommitted work, reports back, and leaves nothing behind", async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home);
  const { item } = await itemOf(tower, 'PROJ-1');
  const work = item?.workspace ?? item?.sourceRepo ?? '';

  await Bun.write(join(work, 'a.txt'), 'one\nchanged here\n');
  gitAt(work, 'add', 'a.txt');
  await Bun.write(join(work, 'a.txt'), 'one\nchanged here\nand not staged\n');
  await Bun.write(join(work, 'new.txt'), 'brand new\n');
  await Bun.write(join(work, '.gitignore'), 'secret.txt\n');
  await Bun.write(join(work, 'secret.txt'), 'kept here\n');

  const before = {
    head: gitAt(work, 'rev-parse', 'HEAD'),
    branch: gitAt(work, 'branch', '--show-current'),
    status: gitAt(work, 'status', '--porcelain'),
    staged: gitAt(work, 'diff', '--cached'),
  };

  await tower.conversations.message(
    'PROJ-1',
    `${RUN_ON_MAC}cat a.txt new.txt; cat secret.txt`,
    'followUp',
    'owner-1',
    [],
  );

  const report = await eventually(async () =>
    (await tower.conversations.snapshot('PROJ-1')).messages.find(
      (message) => message.source === 'agent' && message.text.includes('It exited with 1.'),
    ),
  );

  expect(report.text).toContain('changed here\nand not staged\nbrand new');
  expect(report.text).not.toContain('kept here');
  expect({
    head: gitAt(work, 'rev-parse', 'HEAD'),
    branch: gitAt(work, 'branch', '--show-current'),
    status: gitAt(work, 'status', '--porcelain'),
    staged: gitAt(work, 'diff', '--cached'),
  }).toEqual(before);
  expect(gitAt(work, 'for-each-ref', 'refs/visor')).toBe('');
  await eventually(
    () => gitAt(there, 'worktree', 'list', '--porcelain').split('\n\n').length === 1,
  );
  expect(gitAt(there, 'branch', '--list', 'visor-exec-*')).toBe('');
}, 60_000);

test("a command's worktree runs none of the repository's own hooks", async () => {
  const { folder, tower: home, mac: there } = await checkouts();
  const ran = join(folder, 'hook-ran');
  const hook = join(there, '.git', 'hooks', 'post-checkout');

  await Bun.write(hook, `#!/bin/sh\ntouch '${ran}'\n`);
  await chmod(hook, 0o755);
  await openMac(there);

  const tower = await openTower(home);

  await tower.conversations.message('PROJ-1', `${RUN_ON_MAC}cat a.txt`, 'followUp', 'owner-1', []);
  await eventually(async () =>
    (await tower.conversations.snapshot('PROJ-1')).messages.find(
      (message) => message.source === 'agent' && message.text.includes('It exited with 0.'),
    ),
  );

  expect(await Bun.file(ran).exists()).toBe(false);
}, 60_000);

test('a command reports back the moment it ends, long before it is looked at again', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home, undefined, { timings: { pollMs: 10 * 60_000 } });

  await tower.conversations.message('PROJ-1', `${RUN_ON_MAC}sleep 1`, 'followUp', 'owner-1', []);
  await eventually(async () =>
    (await tower.conversations.snapshot('PROJ-1')).messages.some((message) =>
      message.text.includes('It exited with 0.'),
    ),
  );
}, 60_000);

const reportOn = (tower: Awaited<ReturnType<typeof openTower>>, words: string) =>
  eventually(async () =>
    (await tower.conversations.snapshot('PROJ-1')).messages.find(
      (message) => message.source === 'agent' && message.text.includes(words),
    ),
  );

const answeringFirst = (
  action: string,
  answer: (served: () => Promise<Response>) => Promise<Response> | Response,
) => {
  const serve = peers.get(MAC);
  const asked: string[] = [];

  if (!serve) throw new Error('Mac is not open.');

  peers.set(MAC, async (request) => {
    if (new URL(request.url).pathname !== LINK_RUN_EXEC_PATH) return serve(request);

    const { action: wanted } = (await request.clone().json()) as { action: string };
    const first = wanted === action && !asked.includes(action);

    asked.push(wanted);

    return first ? answer(async () => serve(request)) : serve(request);
  });

  return asked;
};

const unrecognized = () => Response.json({ error: 'Unknown linked instance.' }, { status: 401 });

const cutOff = async (served: () => Promise<Response>) => {
  await served();

  return new Response(
    new ReadableStream({ start: (stream) => stream.error(new TypeError('Socket closed.')) }),
  );
};

const lost = async (served: () => Promise<Response>) => {
  await served();

  throw new TypeError('The reply was lost.');
};

for (const [trouble, action, answer] of [
  ['fails to recognize this one as it is looked at', 'look', unrecognized],
  ['cuts off what it says as it is looked at', 'look', cutOff],
  ['fails to recognize this one as it is sent', 'start', unrecognized],
  ['takes it but its reply is lost', 'start', lost],
] as const) {
  test(`a command still reports back when its instance ${trouble}`, async () => {
    const { tower: home, mac: there } = await checkouts();

    await openMac(there);

    const tower = await openTower(home);
    const asked = answeringFirst(action, answer);

    await tower.conversations.message(
      'PROJ-1',
      `${RUN_ON_MAC}echo finished`,
      'followUp',
      'owner-1',
      [],
    );

    const report = await reportOn(tower, 'It ');

    expect(report.text).toContain('It exited with 0.');
    expect(report.text).toContain('finished');
    expect(asked.filter((each) => each === action).length).toBeGreaterThan(1);
  }, 60_000);
}

test('a command its instance never answers for is stopped there and given up on after a while', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  let ahead = 0;
  const tower = await openTower(home, undefined, { now: () => Date.now() + ahead });
  const serve = peers.get(MAC);
  const asked: string[] = [];

  peers.set(MAC, async (request) => {
    if (new URL(request.url).pathname === LINK_RUN_EXEC_PATH) {
      asked.push(((await request.clone().json()) as { action: string }).action);

      return new Response(null, { status: 503 });
    }

    return serve ? serve(request) : new Response(null, { status: 503 });
  });

  await tower.conversations.message('PROJ-1', `${RUN_ON_MAC}echo ran`, 'followUp', 'owner-1', []);
  await eventually(() => asked.length > 1);
  expect(new Set(asked)).toEqual(new Set(['start']));

  ahead = 11 * 60_000;

  const report = await reportOn(tower, 'It ');

  expect(report.text).toContain("It never reported back: Mac didn't answer.");
  expect(asked.at(-1)).toBe('stop');
}, 60_000);

test('a command whose start went unanswered is never sent again once its time is up', async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  let ahead = 0;

  const tower = await openTower(home, undefined, {
    now: () => Date.now() + ahead,
    timings: { pollMs: 5 * 60_000 },
  });

  const asked = answeringFirst('start', lost);

  await tower.conversations.message('PROJ-1', `${RUN_ON_MAC}echo ran`, 'followUp', 'owner-1', []);
  await eventually(async () =>
    (await tower.harness.inspect(context)).tasks.some(
      ({ record }) =>
        record.kind === 'durable.run-exec' && asked.length > 0 && record.state.status !== 'running',
    ),
  );
  expect(asked).toEqual(['start']);

  ahead = 25 * 60 * 60_000;
  tower.harness.resume();
  await reportOn(tower, 'It ');

  expect(asked).toEqual(['start', 'stop']);
}, 60_000);

test("a Mac that can't find the repository says so, and the work it was sent goes", async () => {
  const { tower: home } = await checkouts();

  await openMac(undefined);

  const tower = await openTower(home);
  const { item } = await itemOf(tower, 'PROJ-1');

  await tower.conversations.message('PROJ-1', `${RUN_ON_MAC}cat a.txt`, 'followUp', 'owner-1', []);

  const report = await eventually(async () =>
    (await tower.conversations.snapshot('PROJ-1')).messages.find(
      (message) => message.source === 'agent' && message.text.includes("It didn't run:"),
    ),
  );

  expect(report.text).toContain("There's no checkout of github.com/acme/site here");
  await eventually(
    () => !gitAt(item?.workspace ?? item?.sourceRepo ?? '', 'for-each-ref', 'refs/visor'),
  );
}, 60_000);

const fifoIn = (directory: string) => {
  const path = join(directory, 'gate');

  Bun.spawnSync(['mkfifo', path]);

  return path;
};

const heldOpen = (fifo: string) => {
  try {
    return openSync(fifo, constants.O_WRONLY | constants.O_NONBLOCK);
  } catch {
    return undefined;
  }
};

const unread = (held: number) => {
  try {
    writeSync(held, '\n');

    return false;
  } catch {
    return true;
  }
};

const release = (held: number) => {
  writeSync(held, 'go\n');
  closeSync(held);
};

const execRefs = (work: string) => gitAt(work, 'for-each-ref', '--format=%(refname)', 'refs/visor');

type Extra = Parameters<typeof openMac>[2];

const blocked = async (extra: Extra = {}, towerExtra: Extra = {}) => {
  const { folder: directory, tower: home, mac: there } = await checkouts();
  const fifo = fifoIn(directory);
  const mac = await openMac(there, {}, extra);
  const tower = await openTower(home, undefined, towerExtra);
  const { item } = await itemOf(tower, 'PROJ-1');
  const work = item?.workspace ?? item?.sourceRepo ?? '';

  await tower.conversations.message(
    'PROJ-1',
    `${RUN_ON_MAC}cat ${fifo}`,
    'followUp',
    'owner-1',
    [],
  );

  const held = await eventually(() => heldOpen(fifo));

  return { held, mac, tower, work, there };
};

test('only the instance a conversation sent its work to may fetch it', async () => {
  const { held, tower, work } = await blocked();
  const [ref] = execRefs(work).split('\n');
  const id = ref?.split('/').at(-1) ?? '';

  const request: LinkedRunBundleRequest = {
    origin: 'PROJ-1',
    run: id,
    repository: 'github.com/acme/site',
    exec: true,
  };

  const asked = (url: string, name: string) => tower.peerRuns.bundleFor({ url, name }, request);

  expect((await asked('https://visor-studio.example.test', 'Studio')).status).toBe(404);
  expect((await asked(TOWER, 'Tower')).status).toBe(404);
  expect((await asked('https://visor-mac.example.test', 'Mac')).status).toBe(200);

  release(held);
  await reportOn(tower, 'It exited with 0.');
}, 60_000);

test('a command still running when its instance restarts reports so, and runs no more', async () => {
  const storage = new MemoryStorage();

  spyOn(storage, 'close').mockResolvedValue(undefined);

  const { held, mac, tower, there } = await blocked({ storage });

  await mac.close();
  await eventually(() => unread(held));
  closeSync(held);
  await openMac(there, {}, { storage });

  const report = await reportOn(tower, "It didn't finish:");

  expect(report.text).toContain('Visor restarted here while the command ran');
  await eventually(
    () => gitAt(there, 'worktree', 'list', '--porcelain').split('\n\n').length === 1,
  );
}, 60_000);

test("the owner's Stop stops the command there and drops the work it was sent", async () => {
  const { held, tower, work, there } = await blocked();

  await tower.conversations.stop('PROJ-1');

  await eventually(() => unread(held));
  closeSync(held);
  await eventually(
    () => gitAt(there, 'worktree', 'list', '--porcelain').split('\n\n').length === 1,
  );
  expect(execRefs(work)).toBe('');
}, 60_000);

test('a Stop while the work is still on its way leaves no branch of it there', async () => {
  const { tower: home, mac: there } = await checkouts();
  const mac = await openMac(there);
  const tower = await openTower(home);
  const { item } = await itemOf(tower, 'PROJ-1');
  const work = item?.workspace ?? item?.sourceRepo ?? '';
  const serve = peers.get(TOWER);
  const fetching = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();

  peers.set(TOWER, async (request) => {
    if (new URL(request.url).pathname === LINK_RUN_BUNDLE_PATH) {
      fetching.resolve();
      await gate.promise;
    }

    return serve ? serve(request) : new Response(null, { status: 503 });
  });

  await tower.conversations.message('PROJ-1', `${RUN_ON_MAC}echo ran`, 'followUp', 'owner-1', []);
  await fetching.promise;

  const exec = execRefs(work).split('/').at(-1) ?? '';
  const stopped = tower.conversations.stop('PROJ-1');

  await eventually(async () =>
    (await mac.harness.inspect(context)).tasks.some(
      ({ record }) => record.kind === 'durable.peer-exec' && record.abortRequested,
    ),
  );
  gate.resolve();
  await stopped;

  await eventually(
    async () =>
      (
        (await mac.peerRuns.execFor(
          { url: TOWER, name: 'Tower' },
          { action: 'look', origin: 'PROJ-1', exec },
        )) as { state?: string }
      ).state === 'failed',
  );
  expect(gitAt(there, 'branch', '--list', 'visor-exec-*')).toBe('');
  expect(gitAt(there, 'worktree', 'list', '--porcelain').split('\n\n')).toHaveLength(1);
}, 60_000);

test('a command that runs out of its minutes is stopped and says so', async () => {
  const { held, tower } = await blocked({ timings: { execMinuteMs: 20 } });

  await reportOn(tower, 'It ran out of its 30 minutes and was stopped.');

  expect(unread(held)).toBe(true);
  closeSync(held);
}, 60_000);

test('a command its instance never says the end of is given up on once its time is long past', async () => {
  let ahead = 0;
  const { held, tower } = await blocked({}, { now: () => Date.now() + ahead });

  ahead = EXEC_KEEP_MS + 31 * 60_000;

  const report = await reportOn(tower, 'never said how it went');

  expect(report.text).toContain('Mac never said how it went.');
  release(held);
}, 60_000);
