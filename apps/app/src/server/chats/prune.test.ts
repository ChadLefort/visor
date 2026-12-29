import { afterEach, expect, mock, test } from 'bun:test';
import { mkdtemp, rm, utimes } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { MemoryStorage } from '@earendil-works/pi-durable';
import { configure, getConfig } from '@logtape/logtape';
import type { LogRecord } from '@logtape/logtape';
import type { Message } from '@visor/shared/chats/transcript';
import { eventually } from '@visor/testing/eventually.fixture';

import { createDesktopBrowsers } from '~/server/browser/desktop';
import { gitAt, makeRepo, removeRepos, writeIn } from '~/server/git/repo.fixture';
import { snoozeConversation } from '~/server/notices/cleared';
import { setPin } from '~/server/pins/pins';
import { createPlanningContext } from '~/server/planning/context';
import type { Application } from '~/server/runtime/application';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { BoardDoc, ItemDoc } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';

import { ChatPrunerDoc, createChatPruner } from './prune';
import type { ChatPruneDependencies } from './prune';
import type { ChatTurn } from './turn';

const OWNER = { id: 'owner', username: 'owner', name: 'Owner' };
const DAY = 86_400_000;
const NOW = Date.parse('2026-06-01T12:00:00Z');
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const captureLogs = async () => {
  const logging = getConfig();
  const records: LogRecord[] = [];

  await configure({
    sinks: { capture: (record) => void records.push(record) },
    loggers: [
      { category: ['visor', 'chats', 'prune'], sinks: ['capture'], lowestLevel: 'warning' },
      { category: ['logtape', 'meta'], lowestLevel: 'warning' },
    ],
    reset: true,
  });
  cleanup.push(async () => {
    if (logging) await configure({ ...logging, reset: true });
  });

  return records;
};

const openApp = async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-prune-'));

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: createFixtureModels().options,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  return app;
};

const chat = async (app: Application, days: number, change: Partial<StoredItem> = {}) => {
  const { key } = await app.chats.createChat({ content: 'Hello.', mode: 'folder' }, OWNER);
  const id = (await app.harness.snapshot(BoardDoc, app.root.id, BACKGROUND_CONTEXT))?.tickets[key];

  if (!id) throw new Error('Missing the chat.');

  await (await app.harness.conversation(id, BACKGROUND_CONTEXT))?.waitForIdle(BACKGROUND_CONTEXT);
  await app.harness.commit(async (tx) => {
    const doc = await tx.doc(ItemDoc, id);

    if (doc.item) {
      Object.assign(doc.item, { updatedAt: new Date(NOW - days * DAY).toISOString(), ...change });
    }
  }, BACKGROUND_CONTEXT);

  return key;
};

const QUESTION: Message = {
  id: 'q',
  role: 'tool',
  text: '',
  toolName: 'ask',
  toolPhase: 'call',
  toolArguments: JSON.stringify({
    question: 'Which one?',
    options: [{ label: 'A' }, { label: 'B' }],
  }),
};

const prunePass = (dependencies: ChatPruneDependencies, sleepUntil = async () => {}) =>
  createChatPruner(dependencies).definition.phases.prune(
    { state: { checkpoint: { phase: 'prune', at: NOW } } } as never,
    { now: () => NOW, sleepUntil } as never,
    BACKGROUND_CONTEXT,
  );

const prune = async (
  app: Application,
  options: {
    asking?: string[];
    carded?: string[];
    bot?: number;
    project?: number;
    beforeRead?: (key: string) => Promise<void>;
  } = {},
) => {
  const removed: string[] = [];

  await prunePass({
    harness: () => app.harness,
    root: () => app.root,
    readSettings: async () => ({
      ...loadConfig({}),
      botChatRetentionDays: options.bot ?? 2,
      projectChatRetentionDays: options.project ?? 30,
    }),
    readTurn: async (key): Promise<ChatTurn> => {
      await options.beforeRead?.(key);

      const { ticket, messages } = await app.conversations.snapshot(key);

      return {
        status: ticket.status,
        messages: options.asking?.includes(key) ? [...messages, QUESTION] : messages,
        ...(options.carded?.includes(key) ? { waits: 'Proposed the co-review council.' } : {}),
      };
    },
    remove: async (key) => {
      await app.chats.remove(key);
      removed.push(key);
    },
    retained: createPlanningContext({
      harness: () => app.harness,
      root: () => app.root,
      context: BACKGROUND_CONTEXT,
    }).retainedConversations,
    trimScreenshots: async () => {},
    context: BACKGROUND_CONTEXT,
  });

  return removed;
};

test('bot chats go after two days and project chats after thirty, by their last message', async () => {
  const app = await openApp();
  const oldBot = await chat(app, 3);
  const freshBot = await chat(app, 1);
  const oldProject = await chat(app, 40, { sourceRepo: '/projects/site' });
  const freshProject = await chat(app, 10, { sourceRepo: '/projects/site' });

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Old ticket', description: '' });

  expect((await prune(app)).sort((a, b) => a.localeCompare(b))).toEqual(
    [oldBot, oldProject].sort((a, b) => a.localeCompare(b)),
  );

  const left = (await app.dashboard()).chats?.map((item) => item.key);

  expect(left?.sort()).toEqual([freshBot, freshProject].sort());
  expect((await app.dashboard()).tickets.map((item) => item.key)).toEqual(['PROJ-1']);
});

test('a chat waiting on an answer, or with uncommitted work, stays; 0 keeps everything', async () => {
  const app = await openApp();
  const asking = await chat(app, 5);
  const { path: worktree } = await makeRepo();

  cleanup.push(removeRepos);
  await writeIn(worktree, 'notes.md', 'Draft.\n');

  const inWorktree = await chat(app, 60, { sourceRepo: '/projects/site', workspace: worktree });

  expect(await prune(app, { asking: [asking] })).toEqual([]);
  expect(await prune(app, { carded: [asking] })).toEqual([]);
  expect(await prune(app, { bot: 0, project: 0 })).toEqual([]);
  await rm(join(worktree, 'notes.md'));
  expect((await prune(app)).sort((a, b) => a.localeCompare(b))).toEqual(
    [asking, inWorktree].sort((a, b) => a.localeCompare(b)),
  );
});

test('a chat whose chat on another instance waits on the owner stays until that clears', async () => {
  const app = await openApp();

  const asking = await chat(app, 5, {
    remoteWaiting: {
      instance: { url: 'https://glados.example.test', name: 'GLaDOS' },
      chat: { key: 'chat-remote', summary: 'Run the audit' },
      kind: 'question',
    },
  });

  expect(await prune(app)).toEqual([]);
  await app.harness.commit(async (tx) => {
    const id = (await tx.doc(BoardDoc, app.root.id)).tickets[asking];
    const doc = id && (await tx.doc(ItemDoc, id));

    if (doc && doc.item) delete doc.item.remoteWaiting;
  }, BACKGROUND_CONTEXT);
  expect(await prune(app)).toEqual([asking]);
});

test('a chat run stays while the conversation that started it does', async () => {
  const app = await openApp();

  await app.jira.createTicket({ key: 'PROJ-1', summary: 'Split it', description: '' });

  const run = await chat(app, 5, { runOf: { key: 'PROJ-1', summary: 'Split it' } });
  const orphan = await chat(app, 5, { runOf: { key: 'PROJ-9', summary: 'Gone' } });

  expect(await prune(app)).toEqual([orphan]);

  await app.root.commit(async (tx) => {
    delete (await tx.doc(BoardDoc, app.root.id)).tickets['PROJ-1'];
  }, BACKGROUND_CONTEXT);
  expect(await prune(app)).toEqual([run]);
});

test("a chat stays while Git can't read its worktree, and goes once the worktree is gone", async () => {
  const app = await openApp();
  const directory = await mkdtemp(join(tmpdir(), 'visor-prune-unreadable-'));

  cleanup.push(() => rm(directory, { recursive: true, force: true }));

  const project = { sourceRepo: '/projects/site' };
  const unreadable = await chat(app, 60, { ...project, workspace: directory });
  const gone = await chat(app, 60, { ...project, workspace: join(directory, 'removed') });

  expect(await prune(app)).toEqual([gone]);

  await rm(directory, { recursive: true, force: true });

  expect(await prune(app)).toEqual([unreadable]);
});

test('a chat that fails to go holds back no other', async () => {
  const app = await openApp();
  const stuck = await chat(app, 5);
  const other = await chat(app, 5);
  const logs = await captureLogs();
  const removed: string[] = [];

  await prunePass({
    harness: () => app.harness,
    root: () => app.root,
    readSettings: async () => loadConfig({}),
    readTurn: async (key) => {
      const { ticket, messages } = await app.conversations.snapshot(key);

      return { status: ticket.status, messages };
    },
    remove: async (key) => {
      if (key === stuck) throw new Error('Its worktree is gone.');

      await app.chats.remove(key);
      removed.push(key);
    },
    retained: async () => new Set(),
    trimScreenshots: async () => {},
    context: BACKGROUND_CONTEXT,
  });

  expect(removed).toEqual([other]);
  expect((await app.dashboard()).chats?.map((item) => item.key)).toEqual([stuck]);
  expect(logs.map((record) => [record.level, record.properties])).toEqual([
    ['warning', { key: stuck }],
  ]);
});

test('a failed pass is logged and the pruner still sleeps until the next hour', async () => {
  const logs = await captureLogs();
  const sleepUntil = mock(async () => {});

  await prunePass(
    {
      harness: () => {
        throw new Error('The Harness is closed.');
      },
      root: () => {
        throw new Error('The Harness is closed.');
      },
      readSettings: async () => {
        throw new Error('Settings are unreadable.');
      },
      readTurn: async () => {
        throw new Error('Unused.');
      },
      remove: async () => {},
      retained: async () => new Set(),
      trimScreenshots: async () => {},
      context: BACKGROUND_CONTEXT,
    },
    sleepUntil,
  );

  expect(logs.map((record) => record.level)).toEqual(['error']);
  expect(sleepUntil).toHaveBeenCalledWith(
    NOW + 3_600_000,
    { phase: 'prune', at: NOW + 3_600_000 },
    BACKGROUND_CONTEXT,
  );
});

test('a pinned chat stays however old it is, and goes once unpinned', async () => {
  const app = await openApp();
  const pinned = await chat(app, 30);
  const other = await chat(app, 30);

  await setPin(app.pins, { pin: { kind: 'item', key: pinned }, pinned: true });

  expect(await prune(app)).toEqual([other]);

  await setPin(app.pins, { pin: { kind: 'item', key: pinned }, pinned: false });

  expect(await prune(app)).toEqual([pinned]);
});

test('a snoozed conversation stays on the calendar until it wakes or is unsnoozed', async () => {
  const app = await openApp();
  const snoozed = await chat(app, 30);
  const other = await chat(app, 30);

  await snoozeConversation(app.context, {
    key: snoozed,
    until: new Date(Date.now() + DAY).toISOString(),
  });
  expect(await prune(app)).toEqual([other]);
  await snoozeConversation(app.context, { key: snoozed, seconds: null });
  expect(await prune(app)).toEqual([snoozed]);
});

test('todo, event and cron references keep old chats until their links are removed', async () => {
  const app = await openApp();
  const todoChat = await chat(app, 30);
  const eventChat = await chat(app, 30);
  const cronChat = await chat(app, 30);
  const unlinked = await chat(app, 30);

  const todo = await app.todos.createTodo({
    title: 'Keep the notes',
    notes: '',
    conversationKeys: [todoChat],
  });

  const event = await app.calendar.createCalendarEvent({
    title: 'Review',
    body: '',
    time: { kind: 'all-day', startDate: '2026-06-10', endDate: '2026-06-11' },
    links: { conversationKeys: [eventChat] },
  });

  const cron = await app.crons.createCron({
    name: 'Review old notes',
    prompt: 'Review the notes.',
    enabled: false,
    timeZone: 'UTC',
    schedule: { kind: 'weekly', days: [1], times: ['09:00'] },
    context: { conversationKeys: [cronChat] },
  });

  expect(await prune(app)).toEqual([unlinked]);
  await app.todos.editTodo(todo.id, {
    title: todo.title,
    notes: todo.notes,
    revision: todo.revision,
  });
  await app.calendar.deleteCalendarEvent(event.id, { revision: event.revision });
  await app.crons.deleteCron(cron.id);
  expect((await prune(app)).sort((a, b) => a.localeCompare(b))).toEqual(
    [todoChat, eventChat, cronChat].sort((a, b) => a.localeCompare(b)),
  );
});

test.each(['event', 'snooze', 'todo'] as const)(
  'a new %s protection during pruning is rechecked before removal',
  async (kind) => {
    const app = await openApp();
    const key = await chat(app, 30);
    let protectedChat = false;

    const removed = await prune(app, {
      beforeRead: async () => {
        if (protectedChat) return;

        protectedChat = true;

        if (kind === 'snooze') {
          await snoozeConversation(app.context, {
            key,
            until: new Date(Date.now() + DAY).toISOString(),
          });
        } else if (kind === 'todo') {
          await app.todos.createTodo({
            title: 'Keep this context',
            notes: '',
            conversationKeys: [key],
          });
        } else {
          await app.calendar.createCalendarEvent({
            title: 'Keep this context',
            body: '',
            time: { kind: 'all-day', startDate: '2026-06-10', endDate: '2026-06-11' },
            links: { conversationKeys: [key] },
          });
        }
      },
    });

    expect(removed).toEqual([]);
    expect((await app.dashboard()).chats?.some((item) => item.key === key)).toBe(true);
  },
);

test('a Visor in a VM leaves cleanup to the computer that made it', async () => {
  const pruner = async (app: Application) =>
    (await app.harness.snapshot(ChatPrunerDoc, app.root.id, BACKGROUND_CONTEXT))?.task;

  expect(await pruner(await openApp())).toBeDefined();

  process.env.VISOR_VM_FOLDER = '/work/shop';
  cleanup.push(async () => {
    delete process.env.VISOR_VM_FOLDER;
  });

  expect(await pruner(await openApp())).toBeUndefined();
});

test("the app's hourly pass closes a pruned chat's browser pane too", async () => {
  const root = await mkdtemp(join(tmpdir(), 'visor-prune-browser-'));

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const clock = { offset: 0 };
  const stopped: string[] = [];

  const open = () =>
    openFixtureApplication({
      config,
      modelOptions: createFixtureModels().options,
      now: () => Date.now() + clock.offset,
      desktopBrowsers: { ...createDesktopBrowsers(), stop: (owner) => stopped.push(owner) },
    });

  const first = await open();
  const old = await chat(first, 30);

  const id = (await first.harness.snapshot(BoardDoc, first.root.id, BACKGROUND_CONTEXT))?.tickets[
    old
  ];

  await first.close();

  clock.offset = 2 * 3_600_000;

  const app = await open();

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  await eventually(async () => (await app.dashboard()).chats?.length === 0);
  expect((await app.dashboard()).chats).toEqual([]);
  expect(stopped).toEqual([String(id)]);
});

test('pruning never runs a clean filter configured in the worktree', async () => {
  const app = await openApp();

  const { root, path: worktree } = await makeRepo({
    '.gitattributes': '* filter=a=b\n',
    'a.txt': 'one\n',
  });

  const marker = join(root, 'prune-filter-ran');
  const later = new Date(Date.now() + 60_000);

  cleanup.push(removeRepos);
  gitAt(worktree, 'config', 'filter.a=b.clean', `touch '${marker}' && cat`);
  await utimes(join(worktree, 'a.txt'), later, later);

  const inWorktree = await chat(app, 60, { sourceRepo: '/projects/site', workspace: worktree });

  expect(await prune(app)).toEqual([inWorktree]);
  expect(await Bun.file(marker).exists()).toBe(false);
});

test('screenshots are trimmed by their setting, and 0 keeps them', async () => {
  const app = await openApp();
  const trims: number[] = [];

  const pass = (screenshotRetentionDays: number) =>
    prunePass({
      harness: () => app.harness,
      root: () => app.root,
      readSettings: async () => ({ ...loadConfig({}), screenshotRetentionDays }),
      readTurn: async () => {
        throw new Error('No chat to read.');
      },
      remove: async () => {},
      retained: async () => new Set(),
      trimScreenshots: async (before) => {
        trims.push(before);
      },
      context: BACKGROUND_CONTEXT,
    });

  await pass(0);
  expect(trims).toEqual([]);
  await pass(30);
  expect(trims).toEqual([NOW - 30 * DAY]);
});
