import { afterEach, expect, spyOn, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { MemoryStorage } from '@earendil-works/pi-durable';
import { withFiles } from '@visor/shared/composer/uploads';

import { profilePaths } from '~/server/database/profile-paths';
import { SplitDoc } from '~/server/orchestration/documents';
import type { StoredRun } from '~/server/orchestration/documents';
import type { Application } from '~/server/runtime/application';
import {
  createFixtureModels,
  FIXTURE_OWNER,
  openFixtureApplication,
} from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { createUploads } from '~/server/uploads/uploads';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const openApp = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-browser-actions-'));
  const config = { ...loadConfig({ JIRA_WORKSPACE: root }), database: join(root, 'state.sqlite') };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  return { app, uploads: createUploads(profilePaths(config.database).uploads) };
};

const settledChat = async (app: Application, content: string) => {
  const { key } = await app.chats.createChat({ content, mode: 'folder' }, FIXTURE_OWNER);
  const id = await app.conversations.conversationId(key);

  await (await app.harness.conversation(id, BACKGROUND_CONTEXT))?.waitForIdle(BACKGROUND_CONTEXT);

  return { key, id };
};

const chatWithFile = async () => {
  const { app, uploads } = await openApp();

  const file = await uploads.save({
    name: 'notes.txt',
    body: 'hi',
  });

  const { key } = await settledChat(app, withFiles('Read this.', [file]));

  return { app, uploads, file, key };
};

test('removing a chat removes the files its messages carried', async () => {
  const { app, uploads, file, key } = await chatWithFile();

  await app.chats.remove(key);
  expect(uploads.file(file.id)).toBeUndefined();
  await expect(app.conversations.conversationId(key)).rejects.toThrow();
});

test('a chat whose transcript cannot be read is still removed', async () => {
  const { app, key } = await chatWithFile();
  const commit = spyOn(app.harness, 'commit').mockRejectedValueOnce(new Error('Read failed'));

  await app.chats.remove(key);
  commit.mockRestore();
  await expect(app.conversations.conversationId(key)).rejects.toThrow();
});

const STUDIO = { url: 'https://studio.example.test', name: 'Studio' };

const run = (title: string, fields: Partial<StoredRun> = {}): StoredRun => ({
  key: title,
  line: 'part',
  title,
  state: 'handed-back',
  instance: STUDIO,
  ...fields,
});

const splitChat = async () => {
  const { app } = await openApp();
  const { key, id } = await settledChat(app, 'Hello.');
  const note = await settledChat(app, 'Write a note.');

  const here: StoredRun = {
    key: note.key,
    line: 'here',
    title: 'Note from this Mac',
    state: 'handed-back',
  };

  const choice = async (runs: StoredRun[]) => {
    await app.harness.commit(async (tx) => {
      (await tx.doc(SplitDoc, id)).runs = runs;
    }, BACKGROUND_CONTEXT);

    return (await app.chats.removableRuns(key)).choice;
  };

  return { here, choice };
};

const studio = run('Note from Studio');

test('finished runs are named, with their instance, and go unless the owner unticks them', async () => {
  const { here, choice } = await splitChat();

  expect(await choice([here, studio])).toEqual({
    label: 'Remove its 2 runs too',
    description:
      'Note from this Mac and Note from Studio (on Studio) leave their lists as well. Their files, worktrees and branches stay on disk.',
    off: 'Left off, its runs stay as conversations of their own.',
    ticked: true,
  });
});

test('one run reads in the singular, and no runs offer nothing', async () => {
  const { choice } = await splitChat();

  expect(await choice([studio])).toMatchObject({
    label: 'Remove its run too',
    description:
      'Note from Studio (on Studio) leaves its list as well. Its files, worktree and branch stay on disk.',
  });
  expect(await choice([])).toBeUndefined();
});

test('a run still working leaves the box off and says ticking it stops that run', async () => {
  const { here, choice } = await splitChat();
  const live = await choice([{ ...here, state: 'working' }, studio]);

  expect(live?.ticked).toBe(false);
  expect(live?.description).toEndWith(' 1 run is still working and stops.');
  expect(
    (
      await choice([
        { ...here, state: 'working' },
        { ...studio, state: 'waiting' },
      ])
    )?.description,
  ).toEndWith(' 2 runs are still working and stop.');
});

test('past two runs, the rest are counted', async () => {
  const { choice } = await splitChat();

  expect((await choice(['A', 'B', 'C', 'D'].map((title) => run(title))))?.description).toStartWith(
    'A (on Studio), B (on Studio), and 2 more leave their lists as well.',
  );
});
