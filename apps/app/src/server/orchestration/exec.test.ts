import { afterEach, expect, test } from 'bun:test';
import { join } from 'node:path';

import { eventually } from '@visor/testing/eventually.fixture';

import {
  checkouts,
  closePeers,
  git,
  itemOf,
  openMac,
  openTower,
  RUN_ON_MAC,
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
