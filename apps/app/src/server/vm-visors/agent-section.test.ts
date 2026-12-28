import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { getCurrentSystemPrompt, getCurrentTools } from '@earendil-works/pi-ai/utils/transcript';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';
import type { SettingsValues } from '@visor/shared/settings/settings';
import { TOOL_NAMES } from '@visor/shared/tools/tool-catalog';

import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  delete process.env.VISOR_VM_FOLDER;
  delete process.env.VISOR_VM_COPY;

  for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const OWNERS = [TOOL_NAMES.connected_tab, TOOL_NAMES.planning_context];

const chatIn = async (
  vm: { copy: boolean } | undefined,
  settings: Pick<SettingsValues, 'managedPortRange'> = {},
  start = async (app: Application, folder: string) =>
    (await app.chats.createChat({ content: 'Hello.', mode: 'folder', folder }, FIXTURE_OWNER)).key,
) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-vm-agent-'));

  const project = join(root, 'project');

  await Bun.spawn(['git', 'init', '--quiet', project]).exited;

  if (vm) {
    process.env.VISOR_VM_FOLDER = project;
    process.env.VISOR_VM_COPY = vm.copy ? '1' : '0';
  }

  const { options, faux } = createFixtureModels();

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), ...settings, database: join(root, 'profile', 'state.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: options,
  });

  cleanups.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  let prompt = '';
  let first = '';
  let tools: string[] = [];

  faux.setResponses([
    ({ messages }) => {
      first = getCurrentSystemPrompt(messages);

      return fauxAssistantMessage(
        OWNERS.map((name) => fauxToolCall(TOOL_NAMES.tool_search, { query: name, limit: 2 })),
        { stopReason: 'toolUse' },
      );
    },
    ({ messages }) => {
      prompt = getCurrentSystemPrompt(messages);
      tools = getCurrentTools(messages).map(({ name }) => name);

      return fauxAssistantMessage('Done.');
    },
  ]);

  await settleChat(app, await start(app, project));

  return { prompt, first, tools };
};

it('offers a chat in a VM none of the tools that reach the owner’s own things', async () => {
  const here = await chatIn(undefined);
  const inside = await chatIn({ copy: true });

  expect(here.tools).toEqual(expect.arrayContaining(OWNERS));
  expect(inside.tools.filter((name) => OWNERS.some((owners) => owners === name))).toEqual([]);
  expect(inside.tools).toEqual(expect.arrayContaining([TOOL_NAMES.bash, TOOL_NAMES.memory]));
});

it('tells an agent in a VM whether its files are a copy, and nothing outside one', async () => {
  const inside = 'You work in a VM';

  expect((await chatIn(undefined)).prompt).not.toContain(inside);
  expect((await chatIn({ copy: true })).prompt).toContain(
    `${inside} on the owner's computer. The project here is a copy.`,
  );
  expect((await chatIn({ copy: true })).prompt).toContain('describes that computer, not where');
  expect((await chatIn({ copy: true })).prompt).toMatch(
    /only that host.*`devvm network log --blocked`/,
  );
  expect((await chatIn({ copy: false })).prompt).toContain(
    "The project's files are the owner's own",
  );
});

it('tells only a run passed in from outside that its commits go back by themselves', async () => {
  const { first, prompt } = await chatIn({ copy: true }, {}, async (app) => {
    const reply = await app.peerRuns.runFor(
      { url: 'https://outside.invalid', name: 'the Visor outside this VM' },
      {
        action: 'start',
        origin: 'outside-1',
        run: 'line-1',
        chat: true,
        summary: 'a larger piece of work',
        path: '/',
        title: 'API part',
        brief: 'Change the API.',
      },
    );

    return 'key' in reply ? reply.key : '';
  });

  for (const said of [first, prompt]) {
    expect(said).toContain('go back by themselves');
    expect(said).not.toContain('bring them back in Visor');
  }

  expect((await chatIn({ copy: true })).prompt).toContain('bring them back in Visor');
});

it('tells an agent in a VM which ports open on the owner’s computer', async () => {
  const { prompt } = await chatIn({ copy: true }, { managedPortRange: { min: 3960, max: 3999 } });

  expect(prompt).toContain('Only ports 3960 to 3999 open on their computer');
});
