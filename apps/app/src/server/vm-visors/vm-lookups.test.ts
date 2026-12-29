import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import { RequestError } from '@visor/shared/responses';
import type { Vm } from '@visor/shared/vms/vm-protocol';

import { createUploads } from '~/server/uploads/uploads';
import { outsideFixture } from '~/server/vm-outside/outside.fixture';
import { unreadableVm } from '~/server/vms/unreadable-vm.fixture';
import type { listVms } from '~/server/vms/vm-cli';

import { createVmChatList } from './chat-list';
import { createVmDeletion } from './deletion';
import { createVmFiles } from './files';
import { createMadeWorktrees } from './made-worktrees';
import { createVmChatRemoval } from './removal';
import { refuseUnsaved } from './unsaved';

const VM = '/work/shop.worktrees/PROJ-1';
const KEY = 'chat-00000000-0000-4000-8000-000000000001';

const profiles: string[] = [];

afterEach(async () => {
  for (const profile of profiles.splice(0)) await rm(profile, { recursive: true, force: true });
});

const setup = async (vms: typeof listVms, keys = [KEY]) => {
  const profile = await mkdtemp(join(tmpdir(), 'visor-vm-lookups-'));
  const gone: string[] = [];

  profiles.push(profile);

  const list = createVmChatList({
    profile,
    ownKeys: async () => new Set(),
    outside: outsideFixture(),
    changed: () => {},
    served: () => {},
    forgotten: async () => {},
    movedOn: () => {},
  });

  await list.keep(
    VM,
    keys.map((key) => ({ ...generalTicket, key, kind: 'chat' as const })),
  );

  const made = createMadeWorktrees(profile);

  await made.save({ path: VM, project: '/work/shop', branch: 'PROJ-1', used: true });

  const guests = {
    to: async () => {
      throw new RequestError('unavailable', 'Nothing here should reach the VM.');
    },
    forget: () => {},
  };

  const removeVm = async () => {
    gone.push('vm');
  };

  return {
    list,
    gone,
    deleteVm: createVmDeletion({
      profile,
      list,
      guests,
      vms,
      removeVm,
      startingIn: () => false,
      leaveProjects: async () => {},
      removed: async () => {},
    }),
    removeChat: createVmChatRemoval({
      bringLast: async () => [],
      profile,
      list,
      guests,
      made,
      usage: () => {
        throw new Error('Nothing here should ask for usage.');
      },
      files: createVmFiles(profile, createUploads(join(profile, 'uploads'))),
      vms,
      starts: { startingIn: () => false, settled: async () => {}, drop: async () => {} },
      usedHere: async () => [],
      retireWorktree: async () => {
        gone.push('worktree');
      },
    }),
  };
};

const request = new Request('http://here/remove', { method: 'POST' });

it('keeps the chat, its worktree and its VM while devvm can’t read that VM', async () => {
  const { list, gone, deleteVm, removeChat } = await setup(unreadableVm(VM));

  await expect(removeChat(request, KEY, VM)).rejects.toThrow(/Fix the file.* The chat stays/);
  await expect(deleteVm(VM)).rejects.toThrow('Fix the file');

  expect(gone).toEqual([]);
  expect(await list.all()).toHaveLength(1);
});

it('removes a chat whose VM is really gone, although devvm can’t read another one', async () => {
  const { list, gone, removeChat } = await setup(unreadableVm('/work/elsewhere'));

  expect((await removeChat(request, KEY, VM)).ok).toBe(true);
  expect(gone).toEqual(['worktree']);
  expect(await list.all()).toEqual([]);
});

it('leaves a copy that Visor never used to devvm’s own check, and refuses one with chats it can’t ask', async () => {
  const copy: Vm = {
    name: 'devvm-proj-1',
    folder: VM,
    running: true,
    clone: true,
    network: 'allowlist',
    image: 'base',
    desktop: false,
  };

  const never = await setup(async () => [copy], []);
  const used = await setup(async () => [copy]);

  expect(await never.deleteVm(VM)).toEqual({ removed: true });
  expect(never.gone).toEqual(['vm']);

  await expect(used.deleteVm(VM)).rejects.toThrow('no password for this VM');
  expect(used.gone).toEqual([]);
});

it('asks a VM about each folder once, however many chats are in it', async () => {
  const bodies: string[] = [];

  await refuseUnsaved(
    {
      request: async (_path, init) => {
        bodies.push(typeof init?.body === 'string' ? init.body : '');

        return Response.json([]);
      },
    },
    {
      folder: VM,
      chats: Array.from({ length: 2000 }, () => ({ workspace: VM })),
      leavesCopy: true,
    },
  );

  expect(bodies.map((body) => JSON.parse(body))).toEqual([{ folder: VM, directories: [VM] }]);
});
