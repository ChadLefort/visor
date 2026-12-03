import { afterEach, expect, mock, spyOn, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { InstanceAnswer } from '@visor/shared/workflow/orchestration';

import { createTargets } from './linked-targets';

const SELF = 'https://visor-mini.example.test';
const TOWER = { url: 'https://visor-tower.example.test', name: 'Tower' };
const STUDIO = { url: 'https://visor-studio.example.test', name: 'Studio' };
const ATTIC = { url: 'https://visor-attic.example.test', name: 'Attic' };
const directories: string[] = [];

afterEach(async () => {
  mock.restore();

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

const targets = (asked: string[]) => {
  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(
      async (input: RequestInfo | URL) => {
        const url = input instanceof Request ? input.url : input.toString();

        if (url.startsWith(ATTIC.url)) throw new TypeError('That instance is offline.');

        return new Response(null, { status: 200 });
      },
      { preconnect: fetch.preconnect },
    ),
  );

  return createTargets({
    link: () => ({
      view: () => ({
        linked: true,
        self: SELF,
        master: SELF,
        members: [{ url: SELF, name: 'Mini' }, TOWER, STUDIO, ATTIC],
        sync: { todos: false, calendar: false },
      }),
      linkedNow: async () => [
        { instance: TOWER, items: [], commands: 1 },
        { instance: STUDIO, items: [] },
        { instance: ATTIC, items: [], error: 'timed out' },
      ],
      peerTls: () => ({}),
    }),
    modelState: { initialize: async () => {}, availableModels: async () => [] },
    instancesFor: async (repository, online) =>
      [TOWER, STUDIO, ATTIC]
        .filter((member) => online(member.url))
        .map((member): InstanceAnswer => {
          asked.push(member.name);

          return { ...member, online: true, repository: 'has', canClone: false };
        }),
  });
};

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
