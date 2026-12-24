import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { InstanceAnswer } from '@visor/shared/workflow/orchestration';

import type { LinkedNeedsNow } from '~/server/needs/linked-needs';

import { createTargets } from './linked-targets';

const TOWER = { url: 'https://visor-tower.example.test', name: 'Tower' };
const STUDIO = { url: 'https://visor-studio.example.test', name: 'Studio' };
const ATTIC = { url: 'https://visor-attic.example.test', name: 'Attic' };
const directories: string[] = [];

afterEach(async () => {
  for (const directory of directories.splice(0)) {
    await rm(directory, { recursive: true, force: true });
  }
});

const checkout = async () => {
  const directory = await mkdtemp(join(tmpdir(), 'visor-targets-'));

  directories.push(directory);
  Bun.spawnSync(['git', 'init', '-q', directory]);
  Bun.spawnSync([
    'git',
    '-C',
    directory,
    'remote',
    'add',
    'origin',
    'git@github.com:acme/site.git',
  ]);

  return directory;
};

const NOW: LinkedNeedsNow = [
  { instance: TOWER, items: [], commands: 1 },
  { instance: STUDIO, items: [] },
  { instance: ATTIC, items: [], error: 'timed out' },
];

const targets = (asked: string[], linkedNow = async () => NOW) =>
  createTargets({
    link: () => ({ peers: () => [TOWER, STUDIO, ATTIC], linkedNow }),
    listed: () => ({ places: [], vms: [] }),
    modelState: { initialize: async () => {}, availableModels: async () => [] },
    instancesFor: async (repository, online) =>
      [TOWER, STUDIO, ATTIC]
        .filter((member) => online(member.url))
        .map((member): InstanceAnswer => {
          asked.push(member.name);

          return { ...member, online: true, repository: 'has', canClone: false };
        }),
  });

test('an offline instance is never asked about the repository', async () => {
  const asked: string[] = [];
  const { instances } = await targets(asked)(await checkout());

  expect(asked).toEqual(['Tower', 'Studio']);
  expect(instances).toContainEqual({ name: 'Attic', online: false });
});

test('an instance running only commands is busy, even for a conversation outside a repository', async () => {
  const { instances } = await targets([])(undefined);

  expect(instances).toEqual([
    { name: 'Tower', online: true, busy: true },
    { name: 'Studio', online: true, busy: false },
    { name: 'Attic', online: false },
  ]);
});

test('an instance whose answer cannot be read is online, though nobody knows how busy', async () => {
  const { instances } = await targets([], async () => [
    { instance: TOWER, items: [], unreadable: true, error: "Tower sent an answer it can't read." },
  ])(undefined);

  expect(instances).toContainEqual({ name: 'Tower', online: true });
});

test('one that fell asleep holds up nobody once it was heard from, and its next answer counts', async () => {
  const asleep = Promise.withResolvers<LinkedNeedsNow>();
  let answer = async () => NOW;
  const read = targets([], () => answer());
  const known = await read(undefined);

  answer = () => asleep.promise;
  expect(await read(undefined)).toEqual(known);

  asleep.resolve([{ instance: TOWER, items: [], error: 'timed out' }]);
  answer = async () => [{ instance: TOWER, items: [], error: 'timed out' }];
  expect((await read(undefined)).instances).toContainEqual({ name: 'Tower', online: false });
});
