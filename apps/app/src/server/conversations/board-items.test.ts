import { afterEach, expect, it } from 'bun:test';
import { mkdtemp, realpath, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { MemoryStorage } from '@earendil-works/pi-durable';

import { setArchived } from '~/server/archive/archive';
import {
  createFixtureModels,
  openFixtureApplication,
  seedProjects,
  settleChat,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { BoardDoc, requireItem } from '~/server/workflow/documents';

import { readBoardItems } from './board-items';

const owner = { id: 'owner', username: 'owner', name: 'Owner' };
const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const open = async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'visor-board-items-')));
  const site = join(root, 'site');

  const app = await openFixtureApplication({
    config: { ...loadConfig({}), database: join(root, 'state.sqlite') },
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  cleanups.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });
  await seedProjects(app, [site]);

  const project = await app.chats.createChat(
    { content: 'Check the footer.', mode: 'folder', folder: site },
    owner,
  );

  const general = await app.chats.createChat({ content: 'Say hello.', mode: 'folder' }, owner);

  await settleChat(app, project.key);
  await settleChat(app, general.key);

  return { app, site, worktree: join(root, 'worktrees', 'footer'), project, general };
};

it("reads each conversation's directories from its item, archived or not", async () => {
  const { app, site, worktree, project, general } = await open();
  const id = await app.conversations.conversationId(project.key);

  await app.harness.commit(async (tx) => {
    Object.assign(await requireItem(tx, id), { workspace: worktree, branch: 'footer-links' });
  }, BACKGROUND_CONTEXT);
  await setArchived(app.context, { key: project.key, archived: true });

  const items = await readBoardItems(app.harness, app.root);

  expect(items).toHaveLength(2);
  expect(items).toContainEqual({
    key: project.key,
    kind: 'chat',
    createdAt: expect.any(String),
    repository: site,
    workspace: worktree,
    branch: 'footer-links',
  });
  expect(items).toContainEqual({ key: general.key, kind: 'chat', createdAt: expect.any(String) });
});

it("counts a project's chats, archived or not, and removes those with it and leaves the others", async () => {
  const { app, site, project, general } = await open();

  const another = await app.chats.createChat(
    { content: 'Check the header.', mode: 'folder', folder: site },
    owner,
  );

  await settleChat(app, another.key);
  await setArchived(app.context, { key: project.key, archived: true });
  expect(await app.projects.countProjectChats({ path: site })).toEqual({ chats: 2 });

  await app.projects.removeProject({ path: site });

  const board = await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT);

  expect(Object.keys(board?.tickets ?? {})).toEqual([general.key]);
  expect(await app.projects.countProjectChats({ path: site })).toEqual({ chats: 0 });
});
