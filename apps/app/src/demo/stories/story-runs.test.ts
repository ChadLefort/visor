import { afterEach, expect, spyOn, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { fixMessage, parseReport, reportFindings } from '@visor/shared/agents/council-findings';
import { eventually } from '@visor/testing/eventually.fixture';
import * as z from 'zod/mini';

import { parseNewChat } from '~/server/chats/actions';

import { TURRETS } from '../projects/project-looks';
import { createSideRepository, git, TURRET_FILES } from '../workspace';
import { openStory } from './story-app.fixture';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const play = async (...flags: string[]) => {
  const demo = await openStory(...flags);
  const { app, repository } = demo;

  cleanups.push(demo.close);

  return {
    ...demo,
    ask: async (content: string) =>
      (await app.chats.createChat(parseNewChat({ content, folder: repository, mode: 'folder' })))
        .key,
    answer: async (key: string, content: string) => {
      const sent = await demo.request(`/api/tickets/${key}/messages`, {
        content,
        requestId: crypto.randomUUID(),
      });

      expect(sent.status).toBeLessThan(300);
    },
    says: (key: string, words: string) =>
      eventually(
        async () => {
          const { messages } = await app.conversations.snapshot(key);

          return messages.some(({ text }) => text.includes(words));
        },
        { message: `The chat never said "${words}".` },
      ),
  };
};

test('a council reads the board, and its one finding gets fixed', async () => {
  const { app, repository, stories, says, answer } = await play('--council-story');

  await stories.seed(app);

  const key = (await app.dashboard()).chats?.[0]?.key ?? '';

  const { id, request, lineup } = await eventually(
    async () => (await app.conversations.snapshot(key)).council?.proposal,
  );

  await app.council.start(key, { id, request, lineup });
  await says(key, 'Worth fixing before it ships.');

  const report = (await app.conversations.snapshot(key)).messages
    .flatMap(({ text }) => reportFindings(parseReport(text)))
    .filter(({ path }) => path === 'src/chambers.ts:15');

  expect(report).toHaveLength(1);

  await answer(key, fixMessage('second-look', report));
  await says(key, 'Chamber 100 comes after chamber 11 now.');
  expect(await readFile(join(repository, 'src/chambers.ts'), 'utf8')).toContain(
    'Number(a.id) - Number(b.id);',
  );
}, 30_000);

test('a split over two machines and this one brings every branch back', async () => {
  const { app, repository, says, ask } = await play(
    '--linked',
    '--open-ticket',
    '--split-parts',
    '--sealed',
  );

  const key = await ask(
    'Split this: the e2e tests on mac-mini, a load test on devbox, the fix here.',
  );

  const { lines } = await eventually(
    async () => (await app.conversations.snapshot(key)).split?.proposal,
  );

  await app.split.startSplit(key, lines);
  await says(key, 'All three are back. Together they pass, and chamber 09 gets its cake.');

  const branches = await git(repository, 'branch', '--list', '--format=%(refname:short)');

  for (const part of ['e2e-every-browser', 'load-test-visitors', 'fix-try-the-oven-again']) {
    expect(branches).toContain(part);
  }
}, 30_000);

test('the open day split has runs that work, hand back and wait for an answer', async () => {
  const { app, repository, stories, answer } = await play('--runs-story', '--sealed');

  const turretProject = join(dirname(repository), TURRETS);

  await createSideRepository(turretProject, TURRET_FILES);
  await app.projects.addProjects({ paths: [turretProject] });
  await stories.settle(app);

  const key = (await app.dashboard()).chats?.find(({ summary }) => summary === 'Open day')?.key;

  if (!key) throw new Error('There is no open day chat.');

  const states = async () =>
    Object.fromEntries(
      ((await app.conversations.snapshot(key)).split?.runs ?? []).map((run) => [
        run.title,
        run.state,
      ]),
    );

  expect(await states()).toEqual({
    'Signs for visitors': 'handed-back',
    'Book a tour': 'working',
    'Map for phones': 'working',
    'Friendlier turrets': 'waiting',
    'Cake for everyone': 'working',
  });

  const turrets = (await app.conversations.snapshot(key)).split?.runs[3]?.key ?? '';

  await answer(key, 'Only hello');
  await eventually(
    async () => (await app.conversations.snapshot(turrets)).ticket.status === 'completed',
  );
}, 30_000);

test('the failing pull request leaves Needs you once its agent has pushed', async () => {
  const { app, ask, says } = await play('--needs-story', '--sealed');

  const checks = async () => {
    const { authored } = await app.panels.github.readPulls();

    return authored.find(({ number }) => number === 121)?.checks;
  };

  expect(await checks()).toBe('failed');

  await says(await ask('About #121 Companion cube shows the wrong size'), 'Watching them.');
  expect(await checks()).toBe('running');
}, 30_000);

test('the cake chat asks, then tries the board with a late cake', async () => {
  const { app, ask, answer, says } = await play('--needs-story', '--sealed');
  const key = await ask('Watch the cake for chamber 09.');

  await eventually(async () => (await app.conversations.snapshot(key)).ticket.question);
  await answer(key, '10 minutes');
  await says(key, 'Trying it with a late cake.');
}, 30_000);

test.each([
  ['@mac-mini run my e2e tests', {}],
  [
    '@mac-mini @openai-codex/gpt-6.2-sol:high run my e2e tests',
    { model: { provider: 'openai-codex', modelId: 'gpt-6.2-sol', thinkingLevel: 'high' } },
  ],
])(
  'the other machine takes "%s" and its report comes back',
  async (content, sent) => {
    const { app, request, receive, says } = await play('--linked', '--e2e-tests', '--sealed');
    const send = globalThis.fetch;

    const posted = spyOn(globalThis, 'fetch').mockImplementation(
      Object.assign(
        (...[input, init]: Parameters<typeof fetch>) => {
          const call = new Request(input, init);

          return new URL(call.url).pathname.startsWith('/api/link/')
            ? Promise.resolve(receive(call))
            : send(call);
        },
        { preconnect: send.preconnect },
      ),
    );

    cleanups.push(async () => posted.mockRestore());

    const started = await request('/api/chats', {
      content,
      mode: 'folder',
      readMentions: true,
    });

    const { key } = z.object({ key: z.string() }).parse(await started.json());
    const { handOffs = [] } = await app.conversations.snapshot(key);

    expect(handOffs).toMatchObject([
      { status: 'started', instance: { name: 'mac-mini' }, ...sent },
    ]);
    await says(key, 'All 640 e2e tests pass.');
  },
  30_000,
);
