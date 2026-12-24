import { rm } from 'node:fs/promises';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { VM_PROVIDER } from '@visor/shared/vms/vm-models';
import { NEW_VM } from '@visor/shared/vms/vm-protocol';

import { parseNewChat } from '~/server/chats/actions';
import type { Application } from '~/server/runtime/application';
import { waitWhile } from '~/server/runtime/news';

import { askHowLate, lateFor, minutesIn } from '../cake/cake-chat';
import { DEMO_MODEL, VM_MODELS } from '../models';
import { callTool, reply, resultsIn } from '../replies/replies';
import type { ChatReply } from '../replies/replies';
import type { PlayCommand } from '../sealed';
import { API_FILES, OVEN_FILES } from '../split-parts/parts';
import type { Story } from '../stories/story';
import { git } from '../workspace';

const VM_CHAT = 'API: try the oven again when it times out.';

const OVEN = 'src/oven.ts';
const MESSAGE = 'Try the oven again when it times out';
const COMMIT = `git commit -qam "${MESSAGE}"`;
const DELETE = 'rm -rf src';
const RESTORE = 'git restore src';
const TEST = 'bun test';
const SEED_MS = 120_000;

const TESTED = ['', ' 42 pass', ' 0 fail', 'Ran 42 tests across 9 files. [1.18s]', ''].join('\n');

const run = (say: string, command: string) => callTool(say, 'bash', { command });

const part = () => [
  callTool('One slow answer and the cake is gone. Giving the oven three tries.', 'write', {
    path: OVEN,
    content: API_FILES[OVEN],
  }),
  run('Keeping that.', COMMIT),
  reply('The oven gets three tries now.'),
];

const tried = () => [
  run('Deleting `src` to try something.', DELETE),
  run('Git puts it back.', RESTORE),
  run('Now the tests.', TEST),
  askHowLate('42 tests pass. One question before I go on.'),
];

const vmReply: ChatReply = ({ owner, messages }) => {
  if (!owner[0]?.startsWith(VM_CHAT)) return undefined;

  if (owner.length > 2) return reply(lateFor(minutesIn(owner.at(-1) ?? '')));

  const asked = messages.findLastIndex(({ role }) => role === 'user');

  return (owner.length === 1 ? part() : tried())[resultsIn(messages.slice(asked))];
};

const seedVmChat = async (app: Application, repository: string) => {
  const started = await app.chats.createChat(
    parseNewChat({
      content: VM_CHAT,
      folder: repository,
      mode: 'worktree',
      vm: NEW_VM,
      agent: { provider: VM_PROVIDER, modelId: DEMO_MODEL, thinkingLevel: 'medium' },
    }),
  );

  const { listed, standings } = app.vmVisors;

  const working = async () => {
    const chat = (await listed()).open.find(({ key }) => key === started.key);

    if (chat?.blocker) throw new Error(`The chat in the VM didn't start: ${chat.blocker}`);

    return !chat?.completion;
  };

  if (!(await waitWhile(standings.news, working, SEED_MS, BACKGROUND_CONTEXT))) {
    throw new Error("The chat in the VM didn't finish its part within two minutes.");
  }
};

export const playVmCommands =
  (folder: string): PlayCommand =>
  (command) => {
    if (command.includes(DELETE)) {
      return { output: rm(join(folder, 'src'), { recursive: true, force: true }).then(() => '') };
    }

    if (command.includes(RESTORE)) return { output: git(folder, 'restore', 'src') };

    if (command.includes(COMMIT)) return { output: git(folder, 'commit', '-qam', MESSAGE) };

    return command.includes(TEST) ? { output: TESTED } : undefined;
  };

export const VM_STORY = {
  files: OVEN_FILES,
  models: [VM_MODELS],
  reply: vmReply,
  seed: seedVmChat,
} satisfies Story;
