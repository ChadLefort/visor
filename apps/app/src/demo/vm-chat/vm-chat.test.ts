import { afterEach, expect, test } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { Vm } from '@visor/shared/vms/vm-protocol';
import { eventually } from '@visor/testing/eventually.fixture';

import { setGitIdentity } from '~/server/git/repo.fixture';

import { openDemoApi } from '../api.fixture';
import { createDemoModels, VM_MODELS } from '../models';
import { NEEDS_STORY } from '../needs/needs-story';
import type { Message } from '../replies/replies';
import { createDemoResponder } from '../script';
import { FIX_FILES, OVEN_FILES } from '../split-parts/parts';
import { createDemoVms } from '../vms';
import { createDemoRepository, git } from '../workspace';
import { playVmCommands, VM_STORY } from './vm-chat-story';
import { createDemoVmVisors } from './vm-visor';

setGitIdentity();

let root: string | undefined;

let vm: ReturnType<typeof createDemoVmVisors> | undefined;
let closeDemo: (() => Promise<void>) | undefined;

afterEach(async () => {
  await vm?.close();
  await closeDemo?.();
  vm = undefined;
  closeDemo = undefined;

  if (root) await rm(root, { recursive: true, force: true });
});

const VM_CHAT = 'Fix: try the oven again when it times out.';

const answer = (owner: string[], results = 0) => {
  const messages: Message[] = [
    ...owner.map((content) => ({ role: 'user' as const, content, timestamp: 0 })),
    ...Array.from({ length: results }, () => ({
      role: 'toolResult' as const,
      toolCallId: 'call',
      toolName: 'bash',
      content: [],
      isError: false,
      timestamp: 0,
    })),
  ];

  return JSON.stringify(VM_STORY.reply({ owner, messages, results })?.content);
};

const TRY = 'Chamber 09 has no cake. Try the free-cake package.';

test('finds out about free-cake and takes it out', () => {
  for (const owner of [[TRY], [VM_CHAT, TRY]]) {
    expect(answer(owner)).toContain('bun add free-cake');
    expect(answer(owner, 1)).toContain('bun test');
    expect(answer(owner, 2)).toContain('black-mesa.example');
    expect(answer(owner, 3)).toContain('The cake is a lie.');
    expect(answer(owner, 3)).toContain('bun remove free-cake');
  }
});

test('fixes the oven instead, unless its chat did that already', () => {
  expect(answer([TRY], 4)).toContain('src/oven.ts');
  expect(answer([TRY], 5)).toContain('git commit');
  expect(answer([TRY], 6)).toContain('42 tests pass');
  expect(answer([VM_CHAT], 0)).toContain('src/oven.ts');
  expect(answer([VM_CHAT], 1)).toContain('git commit');
  expect(answer([VM_CHAT, TRY], 4)).toContain('42 tests pass');
});

test('leaves other chats to the rest of the script', () => {
  expect(answer(['Draft a changelog entry.'])).toBeUndefined();
});

test('the chat does its part in the Visor of a VM and keeps its fix there', async () => {
  const models = () =>
    createDemoModels(createDemoResponder([], '', [VM_STORY.reply]), Infinity, [VM_MODELS]);

  const demo = await openDemoApi((paths, { origin }) => {
    const madeVms: Vm[] = [];

    vm = createDemoVmVisors({ ...paths, origin, models, madeVms, vms: async () => madeVms });

    return { modelOptions: models(), vmVisors: vm.visors };
  });

  closeDemo = demo.close;

  const repository = join(demo.home, 'development', 'test-chambers');

  await createDemoRepository(repository, { files: OVEN_FILES });
  await demo.app.projects.addProjects({ paths: [repository] });
  await VM_STORY.seed(demo.app, repository);

  const chats = async () => (await demo.app.vmVisors.listed()).open;
  const [chat] = await chats();

  expect(chat).toMatchObject({ workspaceRuntime: 'vm' });
  expect(chat?.unseenCompletion).toBe(true);
  await NEEDS_STORY.settle(demo.app);

  const sent = await demo.request(`/api/tickets/${chat?.key}/messages`, {
    content: TRY,
    requestId: crypto.randomUUID(),
  });

  expect(sent.status).toBeLessThan(300);

  const done = await eventually(async () => {
    const text = await (await demo.request(`/api/tickets/${chat?.key}`)).text();

    return text.includes('42 tests pass') ? text : undefined;
  });

  expect(done).toContain('black-mesa.example:443 is blocked');
}, 60_000);

test('a VM is on the list once, however often it opens', async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'vm-list-')));

  const madeVms: Vm[] = [];
  const vms = createDemoVms(root, madeVms);
  const [existing] = await vms.list();
  const made = join(root, 'oven');

  vm = createDemoVmVisors({
    root,
    home: root,
    origin: 'http://127.0.0.1:4310',
    models: () => createDemoModels(createDemoResponder([], '', []), Infinity, [VM_MODELS]),
    madeVms,
    vms: vms.list,
  });

  for (const folder of [existing.folder, made]) {
    await Promise.all([vm.visors.open(folder), vm.visors.open(folder)]);
  }

  const folders = (await vms.list()).map(({ folder }) => folder);

  expect(folders).toContain(made);
  expect(new Set(folders).size).toBe(folders.length);
}, 60_000);

test('the fix is committed in the VM', async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'vm-chat-')));
  await createDemoRepository(root, { files: OVEN_FILES });
  await Bun.write(join(root, 'src/oven.ts'), FIX_FILES['src/oven.ts']);

  const play = playVmCommands(root);

  await play('bun test && git commit -qam "Try the oven again when it times out"')?.output;
  expect(await git(root, 'status', '--porcelain')).toBe('');
  expect(await git(root, 'log', '-1', '--format=%s')).toBe('Try the oven again when it times out');
}, 20_000);
