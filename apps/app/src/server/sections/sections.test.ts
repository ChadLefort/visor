import { afterEach, expect, setSystemTime, test } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { MemoryStorage } from '@earendil-works/pi-durable';

import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { moveSectionRow, readSectionOrder } from '~/server/sections/sections';

const OWNER = { id: 'owner', username: 'owner', name: 'Owner' };
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  setSystemTime();

  for (const close of cleanup.splice(0).reverse()) await close();
});

const openApp = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-sections-'));

  const app = await openFixtureApplication({
    config: {
      ...loadConfig({}),
      jiraProjects: { PROJ: [root] },
      database: join(root, 'state.sqlite'),
    },
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  let minute = 0;

  const chat = async (content: string) => {
    setSystemTime(new Date(Date.UTC(2026, 11, 10, 9, minute++)));

    return (await app.chats.createChat({ content, mode: 'folder' }, OWNER)).key;
  };

  const section = async (id: string) =>
    (await app.dashboard()).sections?.find((shown) => shown.id === id)?.keys;

  return { app, root, chat, section };
};

test('rows nobody placed come first, newest first, and a move keeps the whole section where it was', async () => {
  const { app, chat, section } = await openApp();
  const first = await chat('First.');
  const second = await chat('Second.');
  const third = await chat('Third.');

  expect(await section('chats')).toEqual([third, second, first]);

  await moveSectionRow(app.sections, { key: first, target: third, place: 'before' });
  expect(await section('chats')).toEqual([first, third, second]);

  const fourth = await chat('Fourth.');

  expect(await section('chats')).toEqual([fourth, first, third, second]);
});

test('a move saves only rows that still exist', async () => {
  const { app, chat, section } = await openApp();
  const first = await chat('First.');
  const second = await chat('Second.');
  const third = await chat('Third.');

  await moveSectionRow(app.sections, { key: first, target: third, place: 'before' });
  await app.chats.remove(third);
  await moveSectionRow(app.sections, { key: second, target: first, place: 'before' });

  expect(await section('chats')).toEqual([second, first]);
  expect(await readSectionOrder(app.sections)).toEqual({ chats: [second, first] });
});

test('a row stays in its own section, and one that is gone is refused', async () => {
  const { app, root, chat } = await openApp();
  const key = await chat('A chat.');

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'A ticket', description: '' });

  expect((await app.dashboard()).sections).toEqual([
    { id: 'chats', keys: [key] },
    { id: 'unsorted', keys: [] },
    { id: `project:${root}`, keys: ['PROJ-1'] },
  ]);
  await expect(
    moveSectionRow(app.sections, { key, target: 'PROJ-1', place: 'before' }),
  ).rejects.toThrow('within its own section');
  await expect(
    moveSectionRow(app.sections, { key: 'gone', target: key, place: 'before' }),
  ).rejects.toThrow('is gone');
});

test("a chat started in a project is in that project's section", async () => {
  const { app, chat, section } = await openApp();
  const site = await realpath(await mkdtemp(join(tmpdir(), 'visor-sections-site-')));

  cleanup.push(() => rm(site, { recursive: true, force: true }));
  await Bun.spawn(['git', 'init', '--quiet', site]).exited;
  await app.projects.addProjects({ paths: [site] });

  const general = await chat('No project.');

  const inProject = await app.chats.createChat(
    { content: 'In the project.', folder: site, mode: 'folder' },
    OWNER,
  );

  expect(await section('chats')).toEqual([general]);
  expect(await section(`project:${site}`)).toEqual([inProject.key]);
});
