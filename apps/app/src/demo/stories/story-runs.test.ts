import { afterEach, expect, test } from 'bun:test';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { fixMessage, parseReport, reportFindings } from '@visor/shared/agents/council-findings';
import { eventually } from '@visor/testing/eventually.fixture';

import { parseNewChat } from '~/server/chats/actions';

import { git } from '../workspace';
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

  const key = await ask('Split this: the API on mac-mini, the front-end on devbox, the docs here.');

  const { lines } = await eventually(
    async () => (await app.conversations.snapshot(key)).split?.proposal,
  );

  await app.split.startSplit(key, lines);
  await says(key, 'All three are back, and chamber 09 gets its cake.');

  const branches = await git(repository, 'branch', '--list', '--format=%(refname:short)');

  for (const part of [
    'api-try-the-oven-again',
    'front-end-say-the-cake-is-late',
    'docs-slow-oven',
  ]) {
    expect(branches).toContain(part);
  }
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
