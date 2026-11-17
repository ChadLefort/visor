import { afterEach, expect, mock, test } from 'bun:test';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { PlanningSource } from '@visor/shared/planning';
import { DEFAULT_WORKFLOW } from '@visor/shared/workflow-config';

import type { OwnerPrincipal } from '@/server/auth/principal';
import { calendarDraft } from '@/server/calendar/calendar.fixture';
import {
  chatKey,
  openPlanningFixture,
  otherPlanningOwner,
  planningOwner,
} from '@/server/planning/actions.fixture';
import { BoardDoc } from '@/server/workflow/documents';
import type { AdmissionLink, Engine } from '@/server/workflow/engine';

import { createChatStarter, parseNewChat } from './actions';

const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const fixture = async () => {
  const f = await openPlanningFixture();
  const folder = await mkdtemp(join(tmpdir(), 'pi-planning-chat-'));

  cleanup.push(async () => {
    await f.close();
    await rm(folder, { recursive: true, force: true });
  });

  // Like the engine: the link runs in the commit that would create the item.
  const admit = mock(
    async (input: Parameters<Engine['admit']>[0], _owner: OwnerPrincipal, link?: AdmissionLink) => {
      await f.root.commit(async (tx) => {
        await link?.(tx, input.key);
      }, BACKGROUND_CONTEXT);
      await f.createConversation(input.key);

      return { key: input.key };
    },
  );

  const options = {
    engine: () => ({ admit }) as unknown as Engine,
    settings: async () => ({
      workflow: DEFAULT_WORKFLOW,
      skillsRoot: folder,
      agentsRoot: folder,
    }),
    profileAgents: join(folder, 'no-fixture-agents'),
    projects: async () => [join(folder, 'project')],
    owner: planningOwner,
    linkAdmittedChat: f.planning.linkAdmittedChat,
  };

  return { ...f, folder, admit, options, createChat: createChatStarter(options) };
};

test('a source chat links as it is admitted, recorded only on its to-do or event', async () => {
  const f = await fixture();
  const todo = await f.createTodo();

  const event = await f.actions.createCalendarEvent({
    ...calendarDraft,
    links: { todoIds: [todo.id] },
  });

  for (const source of [
    { kind: 'todo', id: todo.id },
    { kind: 'event', id: event.id },
  ] as const) {
    const chat = await f.createChat({
      content: 'Discuss this source.',
      mode: 'folder',
      planningSource: source,
    });

    const input = f.admit.mock.calls.at(-1)?.[0];

    // Unlinking from the to-do or event then unlinks the chat; nothing else remembers it.
    expect(input).toMatchObject({ key: chat.key });
    expect(input).not.toHaveProperty('planningSources');
    expect(input?.description).toBe('Discuss this source.');
    expect((await f.links(source)).conversationKeys).toEqual([chat.key]);
  }

  expect(f.admit).toHaveBeenCalledTimes(2);
});

test('source chats preserve the selected project and worktree input', async () => {
  const f = await fixture();
  const project = join(f.folder, 'project');

  await mkdir(join(project, '.git'), { recursive: true });

  const todo = await f.createTodo();

  await f.createChat({
    content: 'Discuss the implementation.',
    mode: 'worktree',
    folder: project,
    planningSource: { kind: 'todo', id: todo.id },
  });
  expect(f.admit.mock.calls[0]?.[0]).toMatchObject({
    sourceRepo: project,
    workspaceMode: 'worktree',
  });
});

test('projects and attached files are checked before any source link', async () => {
  const f = await fixture();
  const todo = await f.createTodo();
  const source: PlanningSource = { kind: 'todo', id: todo.id };

  await expect(
    f.createChat({
      content: 'Discuss.',
      mode: 'folder',
      folder: join(f.folder, 'missing'),
      planningSource: source,
    }),
  ).rejects.toThrow('Choose one of your projects');
  await expect(
    f.createChat({
      content: 'Discuss.',
      mode: 'folder',
      fileMentions: [{ folder: f.folder, path: 'notes.md' }],
      planningSource: source,
    }),
  ).rejects.toThrow('folder changed');

  const project = join(f.folder, 'project');
  const readError = new Error('File read failed');

  const readFile = mock(async () => {
    throw readError;
  });

  await mkdir(join(project, '.git'), { recursive: true });
  await expect(
    createChatStarter({ ...f.options, readFile })({
      content: 'Discuss.',
      mode: 'folder',
      folder: project,
      planningSource: source,
      fileMentions: [{ folder: project, path: 'notes.md' }],
    }),
  ).rejects.toBe(readError);
  expect(readFile).toHaveBeenCalledWith(project, 'notes.md');
  expect(f.admit).not.toHaveBeenCalled();
  expect((await f.links(source)).conversationKeys).toEqual([]);
});

test('malformed, foreign, unwired and sandboxed requests never create a chat or a link', async () => {
  const f = await fixture();
  const todo = await f.createTodo();
  const source: PlanningSource = { kind: 'todo', id: todo.id };
  const input = { content: 'Discuss.', mode: 'folder' as const, planningSource: source };

  for (const planningSource of [
    { kind: 'todo', id: '__proto__' },
    { kind: 'task', id: 'task-12345678-1234-4234-8234-123456789abc' },
    { ...source, extra: true },
  ]) {
    expect(() => parseNewChat({ ...input, planningSource })).toThrow();
    await expect(
      f.createChat({ ...input, planningSource: planningSource as PlanningSource }),
    ).rejects.toMatchObject({ code: 'invalid-request' });
  }

  await expect(f.createChat(input, otherPlanningOwner)).rejects.toThrow('To-do not found.');
  await expect(
    createChatStarter({ ...f.options, linkAdmittedChat: undefined })(input),
  ).rejects.toThrow('unavailable');
  await expect(f.createChat(input, planningOwner, 'agent', { sandboxed: true })).rejects.toThrow(
    'unavailable',
  );
  expect(() => parseNewChat({ ...input, content: '' })).toThrow();
  expect((await f.links(source)).conversationKeys).toEqual([]);
  // Only the foreign owner's request got as far as admission, whose commit refused the link.
  expect(f.admit).toHaveBeenCalledTimes(1);
  expect(
    (await f.harness.snapshot(BoardDoc, f.root.id, BACKGROUND_CONTEXT))?.tickets ?? {},
  ).toEqual({});
});

test('a full link list stops admission without evicting existing links', async () => {
  const f = await fixture();
  const keys = Array.from({ length: 20 }, chatKey);
  const todo = await f.createTodo({ conversationKeys: keys });
  const source: PlanningSource = { kind: 'todo', id: todo.id };

  await expect(
    f.createChat({ content: 'Discuss.', mode: 'folder', planningSource: source }),
  ).rejects.toThrow('20 conversation links');
  expect((await f.links(source)).conversationKeys).toEqual(keys);
});
