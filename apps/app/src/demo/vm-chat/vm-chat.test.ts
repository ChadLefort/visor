import { afterEach, expect, test } from 'bun:test';
import { existsSync } from 'node:fs';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { eventually } from '@visor/testing/eventually.fixture';

import { setGitIdentity } from '~/server/git/repo.fixture';

import { openDemoApi } from '../api.fixture';
import { createDemoModels, VM_MODELS } from '../models';
import { NEEDS_STORY } from '../needs/needs-story';
import type { Message } from '../replies/replies';
import { createDemoResponder } from '../script';
import { OVEN_FILES } from '../split-parts/parts';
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

const TRY = "Try whatever you like, it's your own VM.";

test('deletes src, puts it back, runs the tests and asks about the cake', () => {
  expect(answer([VM_CHAT, TRY])).toContain('rm -rf src');
  expect(answer([VM_CHAT, TRY], 1)).toContain('git restore src');
  expect(answer([VM_CHAT, TRY], 2)).toContain('bun test');
  expect(answer([VM_CHAT, TRY], 3)).toContain('How late can the cake be?');
  expect(answer([VM_CHAT, TRY, '5 minutes'])).toContain('5 minutes it is.');
});

test('leaves other chats to the rest of the script', () => {
  expect(answer(['Draft a changelog entry.'])).toBeUndefined();
});

test('the chat does its part in the Visor of a VM and asks its question there', async () => {
  const models = () =>
    createDemoModels(createDemoResponder([], '', [VM_STORY.reply]), Infinity, [VM_MODELS]);

  const demo = await openDemoApi((paths, { origin }) => {
    vm = createDemoVmVisors({ ...paths, origin, models, vms: async () => [] });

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

  const asked = await eventually(async () => {
    const text = await (await demo.request(`/api/tickets/${chat?.key}`)).text();

    return text.includes('How late can the cake be?') ? text : undefined;
  });

  expect(asked).toContain('42 pass');
}, 60_000);

test('src really goes and comes back in the VM', async () => {
  root = await realpath(await mkdtemp(join(tmpdir(), 'vm-chat-')));
  await createDemoRepository(root, { files: OVEN_FILES });

  const play = playVmCommands(root);
  const oven = join(root, 'src/oven.ts');

  await play('rm -rf src')?.output;
  expect(existsSync(oven)).toBe(false);

  await play('git restore src')?.output;
  expect(existsSync(oven)).toBe(true);
  expect(await git(root, 'status', '--porcelain')).toBe('');
});
