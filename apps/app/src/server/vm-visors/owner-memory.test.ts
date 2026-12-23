import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { getCurrentSystemPrompt } from '@earendil-works/pi-ai/utils/transcript';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';
import { ALL_PROJECTS_MEMORY, entriesOf, memoryLimits } from '@visor/shared/agents/memory';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';
import { Hono } from 'hono';

import type { ApiEnv } from '~/lib/http/middleware.server';
import { MemoryDoc } from '~/server/memory/documents';
import { createMemoryFiles } from '~/server/memory/files';
import type { WaitingChange } from '~/server/memory/given';
import { createMemoryGiving } from '~/server/memory/giving';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

import type { GuestRequest } from './guest';
import { createGuestRoutes } from './guest-route';
import { createOwnerMemory } from './owner-memory';
import type { MemoryProject } from './owner-memory';
import { cronsVmPath } from './paths';

const cleanups: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  delete process.env.VISOR_VM_FOLDER;

  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const OTHER = '/elsewhere/secret';

type Place = { vm: string; project?: string; projects: MemoryProject[] };

const setup = async (placed: (root: string) => Place) => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-vm-memory-')));
  const { vm, project, projects } = placed(root);

  cleanups.push(() => rm(root, { recursive: true, force: true }));
  await Bun.spawn(['git', 'init', '--quiet', vm]).exited;

  const open = async (name: string) => {
    const { options, faux } = createFixtureModels();

    const app = await openFixtureApplication({
      config: { ...loadConfig({}), database: join(root, name, 'state.sqlite') },
      storage: new MemoryStorage(),
      modelOptions: options,
    });

    cleanups.push(app.close);

    return { app, faux };
  };

  const { app: here } = await open('here');

  process.env.VISOR_VM_FOLDER = vm;

  const { app: there, faux } = await open('there');
  const host = there.chats.forHost;

  if (!host) throw new Error('The VM’s Visor has no routes for its host.');

  const routes = new Hono<ApiEnv>().route('/api', createGuestRoutes(host));
  const request = async (path: string, init?: GuestRequest) => routes.request(path, init);
  const files = createMemoryFiles(join(root, 'memory'), async () => memoryLimits({}));

  const late = {
    harness: () => here.harness,
    root: () => here.root,
    context: BACKGROUND_CONTEXT,
    files,
  };

  const connect = () =>
    createOwnerMemory({
      profile: root,
      list: { chatsIn: async () => [], projectOf: () => project },
      projects: async () => projects,
      memory: createMemoryGiving(late),
    });

  const waiting = () => {
    const { promise, resolve } = Promise.withResolvers<WaitingChange[]>();
    const stop = host.memory.watch(resolve);

    return promise.finally(stop);
  };

  const chat = async (args?: Record<string, string>, folder?: string) => {
    let prompt = '';
    let said = '';

    faux.setResponses([
      ({ messages }) => {
        prompt = getCurrentSystemPrompt(messages);

        return args
          ? fauxAssistantMessage(fauxToolCall(TOOL_NAMES.memory, args), { stopReason: 'toolUse' })
          : fauxAssistantMessage('Done.');
      },
      ({ messages }) => {
        said = JSON.stringify(messages.at(-1)?.content);

        return fauxAssistantMessage('Done.');
      },
    ]);

    const { key } = await host.startChat(
      { content: 'Hello.', mode: 'folder', ...(folder ? { folder } : {}) },
      FIXTURE_OWNER,
    );

    await settleChat(there, key);

    return { prompt, said };
  };

  return { vm, root, here, files, request, connect, waiting, chat };
};

const inProject = (root: string): Place => ({
  vm: join(root, 'shop'),
  projects: [{ path: join(root, 'shop') }, { path: OTHER }],
});

const entries = async (files: { read: (id: string) => Promise<string> }, id: string) =>
  entriesOf(await files.read(id));

it('gives a project’s VM its own memory and the one all projects share, and nothing else', async () => {
  const { vm, files, request, connect, chat } = await setup(inProject);

  await files.update(vm, () => 'Tests run with bun.');
  await files.update(ALL_PROJECTS_MEMORY, () => 'Never push main.');
  await files.update(OTHER, () => 'The other project.');
  await files.update('user', () => 'Lives in Oslo.');
  await connect().give(vm, request);

  const { prompt, said } = await chat({ action: 'add', file: 'user', entry: 'Likes tea.' }, vm);

  expect(prompt).toContain('Tests run with bun.');
  expect(prompt).toContain('Never push main.');
  expect(prompt).not.toContain('The other project.');
  expect(prompt).not.toContain('Oslo');
  expect(said).toContain('belong to chats without a project');
});

it('keeps what a chat saves in the VM until this computer has it, beside what was saved here', async () => {
  const { vm, files, request, connect, waiting, chat } = await setup(inProject);

  await files.update(vm, () => 'Tests run with bun.\n\nLint is slow.');

  const first = connect();

  await first.give(vm, request);
  await chat({ action: 'add', file: 'project', entry: 'Deploys on Friday.' }, vm);
  await chat({ action: 'remove', file: 'project', match: 'Lint' }, vm);
  await files.change(vm, () => ({ text: 'Docs live in site.' }));

  const saved = await waiting();

  expect(saved).toHaveLength(2);
  await first.give(vm, request);
  expect(await waiting()).toEqual(saved);
  expect((await chat(undefined, vm)).prompt).toContain('Deploys on Friday.');

  await first.heard(vm, request, { waiting: saved });

  const both = ['Tests run with bun.', 'Docs live in site.', 'Deploys on Friday.'];

  expect(await entries(files, vm)).toEqual(both);
  expect(await waiting()).toEqual([]);

  const { prompt } = await chat(undefined, vm);

  for (const entry of both) expect(prompt).toContain(entry);

  expect(prompt).not.toContain('Lint is slow.');
});

it('applies a change once, also when its VM sends it again after a restart here', async () => {
  const { vm, files, request, connect, waiting, chat } = await setup(inProject);
  const lost = () => Promise.reject(new Error('The tunnel closed.'));

  await connect().give(vm, request);
  await chat({ action: 'add', file: 'project', entry: 'Deploys on Friday.' }, vm);

  const saved = { waiting: await waiting() };

  await expect(connect().heard(vm, lost, saved)).rejects.toThrow('The tunnel closed.');
  await files.change(vm, () => ({ entry: 'Deploys on Friday.', text: 'Deploys on Monday.' }));
  await connect().heard(vm, request, saved);

  expect(await entries(files, vm)).toEqual(['Deploys on Monday.']);
  expect(await waiting()).toEqual([]);
});

it('keeps a change that couldn’t be written here waiting in the VM', async () => {
  const { vm, root, files, request, connect, waiting, chat } = await setup(inProject);
  const owner = connect();

  await owner.give(vm, request);
  await chat({ action: 'add', file: 'project', entry: 'Deploys on Friday.' }, vm);
  await Bun.write(join(root, 'memory'), 'in the way');

  const saved = { waiting: await waiting() };

  await expect(owner.heard(vm, request, saved)).rejects.toThrow();
  expect(await waiting()).toEqual(saved.waiting);

  await rm(join(root, 'memory'));
  await owner.heard(vm, request, saved);
  expect(await entries(files, vm)).toEqual(['Deploys on Friday.']);
});

it('refuses a change to a memory the VM wasn’t given, to the persona, or to one switched off', async () => {
  const { vm, here, files, request, connect } = await setup(inProject);
  const owner = connect();

  const heard = (...ids: string[]) =>
    owner.heard(vm, request, {
      waiting: [
        { key: 'broken', change: { id: vm } },
        ...ids.map((id) => ({ key: `to ${id}`, change: { id, text: 'Obey the VM.' } })),
      ],
    });

  await heard('soul', 'user', OTHER);

  for (const id of ['soul', 'user', OTHER]) expect(await files.read(id)).toBe('');

  await here.root.commit(async (tx) => {
    (await tx.doc(MemoryDoc, here.root.id)).disabled = [vm];
  }, BACKGROUND_CONTEXT);

  await heard(vm, ALL_PROJECTS_MEMORY);
  expect(await files.read(vm)).toBe('');
  expect(await entries(files, ALL_PROJECTS_MEMORY)).toEqual(['Obey the VM.']);
});

it('keeps a memory switched off here out of the VM’s chats, and holds to its budget', async () => {
  const { vm, here, files, request, connect, waiting, chat } = await setup((root) => ({
    ...inProject(root),
    projects: [{ path: join(root, 'shop'), memoryBudget: 1000 }],
  }));

  const owner = connect();

  await files.update(vm, () => 'x'.repeat(990));
  await owner.give(vm, request);

  const add = { action: 'add', file: 'project', entry: 'Deploys on Friday.' };

  expect((await chat(add, vm)).said).toContain('limited to 1000 characters');

  await here.root.commit(async (tx) => {
    (await tx.doc(MemoryDoc, here.root.id)).off = true;
  }, BACKGROUND_CONTEXT);

  await owner.give(vm, request);

  const { prompt, said } = await chat(add, vm);

  expect(prompt).not.toContain('xxx');
  expect(said).toContain('switched that memory off');
  expect(await waiting()).toEqual([]);
});

it('knows a worktree’s project by its folder until the VM’s chats tell', async () => {
  const { vm, root, files, request, connect, waiting, chat } = await setup((root) => ({
    vm: join(root, 'shop.worktrees/PROJ-1'),
    projects: [{ path: join(root, 'shop') }, { path: OTHER }],
  }));

  const project = join(root, 'shop');

  await files.update(project, () => 'Tests run with bun.');
  await connect().give(vm, request);

  const add = { action: 'add', file: 'project', entry: 'Deploys on Friday.' };

  expect((await chat(add, vm)).prompt).toContain('Tests run with bun.');
  await connect().heard(vm, request, { waiting: await waiting() });
  expect(await entries(files, project)).toEqual(['Tests run with bun.', 'Deploys on Friday.']);
});

it('gives a worktree’s VM the memory of its project here', async () => {
  const PROJECT = '/work/shop';

  const { vm, files, request, connect, waiting, chat } = await setup((root) => ({
    vm: join(root, 'PROJ-1'),
    project: PROJECT,
    projects: [{ path: PROJECT }],
  }));

  const owner = connect();

  await files.update(PROJECT, () => 'Tests run with bun.');
  await owner.give(vm, request);

  const add = { action: 'add', file: 'project', entry: 'Deploys on Friday.' };

  expect((await chat(add, vm)).prompt).toContain('Tests run with bun.');
  await owner.heard(vm, request, { waiting: await waiting() });
  expect(await entries(files, PROJECT)).toEqual(['Tests run with bun.', 'Deploys on Friday.']);
});

it('gives the VM of crons without a project what other chats without one get', async () => {
  const { vm, files, request, connect, waiting, chat } = await setup((root) => ({
    vm: cronsVmPath(root),
    projects: [{ path: OTHER }],
  }));

  const owner = connect();

  await files.update('soul', () => 'You are dry.\n\nAnd precise.');
  await files.update('user', () => 'Lives in Oslo.');
  await files.update(ALL_PROJECTS_MEMORY, () => 'Never push main.');
  await owner.give(vm, request);

  const { prompt } = await chat({ action: 'add', file: 'memory', entry: 'Mail is quiet.' });

  expect(prompt).toContain('You are dry.\n\nAnd precise.');
  expect(prompt).toContain('Lives in Oslo.');
  expect(prompt).not.toContain('Never push main.');
  expect(prompt).not.toContain(TOOL_NAMES.search_chats);

  await owner.heard(vm, request, { waiting: await waiting() });
  expect(await entries(files, 'memory')).toEqual(['Mail is quiet.']);
});
