import { afterEach, expect, spyOn, test } from 'bun:test';
import { closeSync, constants, openSync, writeSync } from 'node:fs';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';
import { eventually } from '@visor/testing/eventually.fixture';

import {
  checkouts,
  closePeers,
  git,
  itemOf,
  openMac,
  openTower,
  RUN_ON_MAC,
  TOWER,
} from './peer-runs.fixture';

afterEach(closePeers);

test("a command runs on Mac against the conversation's uncommitted work, reports back, and leaves nothing behind", async () => {
  const { tower: home, mac: there } = await checkouts();

  await openMac(there);

  const tower = await openTower(home);
  const { item } = await itemOf(tower, 'PROJ-1');
  const work = item?.workspace ?? item?.sourceRepo ?? '';

  await Bun.write(join(work, 'a.txt'), 'one\nchanged here\n');
  git(work, 'add', 'a.txt');
  await Bun.write(join(work, 'a.txt'), 'one\nchanged here\nand not staged\n');
  await Bun.write(join(work, 'new.txt'), 'brand new\n');
  await Bun.write(join(work, '.gitignore'), 'secret.txt\n');
  await Bun.write(join(work, 'secret.txt'), 'kept here\n');

  const before = {
    head: git(work, 'rev-parse', 'HEAD'),
    branch: git(work, 'branch', '--show-current'),
    status: git(work, 'status', '--porcelain'),
    staged: git(work, 'diff', '--cached'),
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
    head: git(work, 'rev-parse', 'HEAD'),
    branch: git(work, 'branch', '--show-current'),
    status: git(work, 'status', '--porcelain'),
    staged: git(work, 'diff', '--cached'),
  }).toEqual(before);
  expect(git(work, 'for-each-ref', 'refs/visor')).toBe('');
  await eventually(() => git(there, 'worktree', 'list', '--porcelain').split('\n\n').length === 1);
  expect(git(there, 'branch', '--list', 'visor-exec-*')).toBe('');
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
  expect(git(item?.workspace ?? item?.sourceRepo ?? '', 'for-each-ref', 'refs/visor')).toBe('');
}, 60_000);

const fifoIn = (folder: string) => {
  const path = join(folder, 'gate');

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

const reportOn = (tower: Awaited<ReturnType<typeof openTower>>, words: string) =>
  eventually(async () =>
    (await tower.conversations.snapshot('PROJ-1')).messages.find(
      (message) => message.source === 'agent' && message.text.includes(words),
    ),
  );

const execRefs = (work: string) => git(work, 'for-each-ref', '--format=%(refname)', 'refs/visor');

const blocked = async (extra: Parameters<typeof openMac>[2] = {}) => {
  const { folder, tower: home, mac: there } = await checkouts();
  const fifo = fifoIn(folder);
  const mac = await openMac(there, {}, extra);
  const tower = await openTower(home);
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
  const request = { origin: 'PROJ-1', run: id, repository: 'github.com/acme/site', exec: true };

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
  await eventually(() => git(there, 'worktree', 'list', '--porcelain').split('\n\n').length === 1);
}, 60_000);

test("the owner's Stop stops the command there and drops the work it was sent", async () => {
  const { held, tower, work, there } = await blocked();

  await tower.conversations.stop('PROJ-1');

  await eventually(() => unread(held));
  closeSync(held);
  await eventually(() => git(there, 'worktree', 'list', '--porcelain').split('\n\n').length === 1);
  expect(execRefs(work)).toBe('');
}, 60_000);

test('a command that runs out of its minutes is stopped and says so', async () => {
  const { held, tower } = await blocked({ execMinuteMs: 20 });

  await reportOn(tower, 'It ran out of its 30 minutes and was stopped.');

  expect(unread(held)).toBe(true);
  closeSync(held);
}, 60_000);
