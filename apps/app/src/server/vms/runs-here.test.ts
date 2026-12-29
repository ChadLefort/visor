import { afterEach, expect, spyOn, test } from 'bun:test';
import { mkdir, mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable';
import { eventually } from '@visor/testing/eventually.fixture';
import { $ } from 'bun';

import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
  seedProjects,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { ItemDoc, requireItem, WorkspaceDoc } from '~/server/workflow/documents';

import { OLD_VM_WORK } from './runs-here';

const KEY = 'PROJ-1';
const context = BACKGROUND_CONTEXT;
const cleanup: (() => Promise<unknown>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const conversationOf = async (app: Application, key = KEY) => {
  const id = await app.conversations.conversationId(key);
  const conversation = await app.harness.conversation(id, context);

  if (!conversation) throw new Error(`No ${key}.`);

  return conversation;
};

const said = async (app: Application) =>
  (await app.conversations.snapshot(KEY)).messages.map(({ text }) => text).join('\n');

const git = async (cwd: string, ...args: string[]) =>
  (await $`git -c user.name=Test -c user.email=test@example.com ${args}`.cwd(cwd).text()).trim();

const setup = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-runs-here-')));
  const site = join(root, 'site');
  const workspace = join(root, 'worktree');
  const models = createFixtureModels();
  const storage = new MemoryStorage();

  cleanup.push(() => rm(root, { recursive: true, force: true }));
  await mkdir(workspace);
  await Bun.spawn(['git', 'init', '--quiet', site]).exited;

  const open = () =>
    openFixtureApplication({
      config: {
        ...loadConfig({}),
        jiraProjects: { PROJ: [site] },
        database: join(root, 'state.sqlite'),
      },
      storage,
      modelOptions: models.options,
    });

  const start = (app: Application) =>
    app.jira.createTicket({ key: KEY, summary: 'Fix the cart', description: '' }, FIXTURE_OWNER);

  const startedOldWay = async () => {
    const app = await open();

    await seedProjects(app, [site]);
    await start(app);

    const conversation = await conversationOf(app);

    await conversation.waitForIdle(context);
    await conversation.commit(async (tx) => {
      Object.assign(await requireItem(tx, conversation.id), {
        workspace,
        branch: 'cart',
        workspaceRuntime: 'vm',
      });
      Object.assign(await tx.doc(WorkspaceDoc, conversation.id), {
        sourceRepo: site,
        workspace,
        branch: 'cart',
        mode: 'vm',
      });
    }, context);

    return app;
  };

  const quit = async (app: Application) => {
    const keeps = spyOn(storage, 'close').mockResolvedValue();

    await app.close();
    keeps.mockRestore();
  };

  return { root, site, workspace, models, open, start, startedOldWay, quit };
};

test('a ticket from an old VM keeps its files and conversation, and never runs here', async () => {
  const { workspace, models, open, startedOldWay, quit } = await setup();

  models.faux.setResponses([fauxAssistantMessage('I read the cart.')]);
  await quit(await startedOldWay());
  await Bun.write(join(workspace, 'cart.ts'), 'mine');

  const app = await open();
  const status = async () => (await app.conversations.snapshot(KEY)).ticket;

  cleanup.push(() => app.close());
  await eventually(async () => (await status()).status === 'blocked');
  expect(await status()).toMatchObject({ blocker: OLD_VM_WORK, workspaceRuntime: 'vm', workspace });
  expect(await said(app)).toContain('I read the cart.');

  const calls = models.faux.state.callCount;
  const send = () => app.conversations.message(KEY, 'Go on.', 'followUp', crypto.randomUUID());

  await expect(send()).rejects.toThrow(OLD_VM_WORK);
  await expect(app.split.startSplit(KEY)).rejects.toThrow(OLD_VM_WORK);
  expect(models.faux.state.callCount).toBe(calls);

  await app.conversations.runShell(KEY, {
    requestId: crypto.randomUUID(),
    command: 'touch ran',
    shared: false,
  });
  await eventually(
    async () =>
      (await app.conversations.snapshot(KEY)).messages.at(-1)?.shell?.status !== 'running',
  );
  expect(await Bun.file(join(workspace, 'ran')).exists()).toBe(false);

  expect(await Bun.file(join(workspace, 'cart.ts')).text()).toBe('mine');
});

test('an agent still at work for an old VM runs nothing on this computer', async () => {
  const { workspace, models, startedOldWay } = await setup();
  const app = await startedOldWay();
  const results: string[] = [];

  cleanup.push(() => app.close());
  models.faux.setResponses([
    fauxAssistantMessage(fauxToolCall('bash', { command: `touch ${join(workspace, 'ran')}` }), {
      stopReason: 'toolUse',
    }),
    ({ messages }) => {
      results.push(JSON.stringify(messages.at(-1)));

      return fauxAssistantMessage('Stopped.');
    },
  ]);

  const conversation = await conversationOf(app);

  await conversation.submit({ type: 'input', content: 'A part reported back.' }, context);
  await conversation.waitForIdle(context);
  expect(results[0]).toContain('Visor no longer runs this in its old VM');
  expect(await Bun.file(join(workspace, 'ran')).exists()).toBe(false);
});

test('a ticket from an old VM can be removed and started again, and its branch, commits and files stay', async () => {
  const { site, workspace, start, startedOldWay } = await setup();
  const app = await startedOldWay();

  cleanup.push(() => app.close());
  await git(site, 'commit', '--quiet', '--allow-empty', '-m', 'Start');
  await git(site, 'worktree', 'add', '--quiet', '-b', 'cart', workspace);
  await git(workspace, 'commit', '--quiet', '--allow-empty', '-m', 'Fix the cart');
  await Bun.write(join(workspace, 'cart.ts'), 'mine');
  await app.conversations.stop(KEY);
  await app.chats.remove(KEY).catch(() => app.chats.remove(KEY));

  expect(await git(site, 'log', '-1', '--format=%s', 'cart')).toBe('Fix the cart');
  expect(await git(workspace, 'branch', '--show-current')).toBe('cart');
  expect(await Bun.file(join(workspace, 'cart.ts')).text()).toBe('mine');
  expect(await start(app)).toMatchObject({ workspaceRuntime: 'host', status: 'running' });
});

test('work that nobody placed never starts here for a project that runs in a VM', async () => {
  const { site, startedOldWay } = await setup();
  const app = await startedOldWay();

  cleanup.push(() => app.close());
  await app.projects.editProject({
    path: site,
    name: 'site',
    color: 'default',
    icon: 'auto',
    vm: site,
  });

  const admit = (runsHere?: true) =>
    app.context.engine().admit(
      {
        key: `chat-${crypto.randomUUID()}`,
        source: 'local',
        kind: 'chat',
        summary: 'Look around',
        description: 'Look around.',
        sourceRepo: site,
        workspaceMode: 'folder',
        runsHere,
      },
      FIXTURE_OWNER,
    );

  await expect(admit()).rejects.toThrow('runs in a VM, and this would run on your computer');

  const { key } = await admit(true);
  const { id } = await conversationOf(app, key);

  expect((await app.harness.snapshot(ItemDoc, id, context))?.item?.workspaceRuntime).toBe('host');
});
