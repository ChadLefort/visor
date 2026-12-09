import { expect, it } from 'bun:test';

import type { Ticket } from '@visor/shared/chats/ticket';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { ModelFallback } from '@visor/shared/models/model-availability';

import { createNoticeWatch } from './notices';

const item: Ticket = {
  key: 'PROJ-1',
  source: 'jira',
  kind: 'coding',
  summary: 'Fix the login',
  description: '',
  conversationId: 'conversation-1',
  mode: 'manual',
  status: 'running',
  stage: 'implement',
  stages: [],
  results: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
};

const chat = (key: string, status: Ticket['status']): Ticket => ({
  ...item,
  key,
  kind: 'chat',
  source: 'local',
  summary: `Chat ${key}`,
  status,
});

const dashboard = (tickets: Ticket[], chats: Ticket[] = []): Dashboard => ({
  tickets,
  chats,
  jira: { enabled: false, baseline: false },
  archivedCount: 0,
  doneTodos: 0,
  capabilities: { chrome: false },
});

it('starts from a baseline, then notifies once for each new need and finished chat', () => {
  const watch = createNoticeWatch();
  const quiet = new Set(['chat-discord']);

  expect(
    watch(
      dashboard(
        [{ ...item, status: 'approval' }],
        [chat('chat-a', 'running'), chat('chat-c', 'running'), chat('chat-discord', 'running')],
      ),
      quiet,
    ),
  ).toEqual([]);

  const next = watch(
    dashboard(
      [
        { ...item, status: 'approval' },
        { ...item, key: 'PROJ-2', status: 'blocked', blocker: 'Which branch?' },
      ],
      [
        chat('chat-a', 'waiting'),
        chat('chat-b', 'waiting'),
        chat('chat-discord', 'waiting'),
        { ...chat('chat-c', 'waiting'), question: 'Force push now?' },
      ],
    ),
    quiet,
  );

  expect(next).toEqual([
    {
      title: 'PROJ-2 · Blocked',
      body: 'Which branch?',
      path: '/development/PROJ-2',
      tag: 'PROJ-2:blocked:implement:0',
    },
    { title: 'Chat chat-a', body: 'Replied', path: '/chat/chat-a', tag: 'chat-a' },
    { title: 'Chat chat-c', body: 'Force push now?', path: '/chat/chat-c', tag: 'chat-c' },
  ]);
});

it("doesn't notify for chats the owner stopped or that are still working", () => {
  const watch = createNoticeWatch();

  watch(dashboard([], [chat('chat-a', 'running'), chat('chat-b', 'running')]), new Set());

  expect(
    watch(dashboard([], [chat('chat-a', 'stopped'), chat('chat-b', 'running')]), new Set()),
  ).toEqual([]);
});

it("doesn't notify for a chat archived as it finishes, like a clean cron run", () => {
  const watch = createNoticeWatch();

  watch(dashboard([], [chat('cron-run', 'running')]), new Set());

  expect(
    watch(
      dashboard([], [{ ...chat('cron-run', 'completed'), archivedAt: '2026-01-01T00:01:00.000Z' }]),
      new Set(),
    ),
  ).toEqual([]);
});

it('notifies for an event or todo once, and not for one already overdue when it appears', () => {
  const watch = createNoticeWatch();
  const now = Date.parse('2026-11-01T12:00:00.000Z');

  const todo = (id: string, dueAt: string) => ({
    id: `todo-12345678-1234-4234-8234-12345678900${id}`,
    revision: 0,
    title: `Todo ${id}`,
    notes: '',
    dueAt,
    createdAt: '2026-11-01T09:00:00.000Z',
    updatedAt: '2026-11-01T09:00:00.000Z',
  });

  const event = {
    id: 'event-11111111-1111-4111-8111-111111111111',
    title: 'Design review',
    body: '',
    time: {
      kind: 'timed' as const,
      start: '2026-11-01T12:10:00.000Z',
      end: '2026-11-01T13:00:00.000Z',
      timeZone: 'UTC',
    },
    revision: 0,
    createdAt: '2026-11-01T09:00:00.000Z',
    updatedAt: '2026-11-01T09:00:00.000Z',
  };

  expect(watch(dashboard([]), new Set(), now)).toEqual([]);

  const planned = {
    ...dashboard([]),
    upcoming: { events: [event], home: [] },
    todos: [todo('1', '2026-11-01T11:59:00.000Z'), todo('2', '2026-10-30T09:00:00.000Z')],
  };

  expect(watch(planned, new Set(), now).map((notice) => notice.title)).toEqual([
    'Design review in 10 min',
    'Todo 1 is due',
  ]);
  expect(watch(planned, new Set(), now + 60_000)).toEqual([]);
});

const standup = {
  id: 'calendar.work|standup|1',
  calendar: { id: 'calendar.work', name: 'Work' },
  title: 'Standup',
  time: {
    kind: 'timed' as const,
    start: '2026-11-01T12:10:00.000Z',
    end: '2026-11-01T12:30:00.000Z',
  },
};

const haircut = {
  id: 'event-11111111-1111-4111-8111-111111111111',
  title: 'Haircut',
  body: '',
  reminder: '30m' as const,
  time: {
    kind: 'timed' as const,
    start: '2026-11-01T12:25:00.000Z',
    end: '2026-11-01T13:00:00.000Z',
    timeZone: 'UTC',
  },
  revision: 0,
  createdAt: '2026-11-01T09:00:00.000Z',
  updatedAt: '2026-11-01T09:00:00.000Z',
};

const plants = {
  id: 'todo-12345678-1234-4234-8234-123456789001',
  revision: 0,
  title: 'Water the plants',
  notes: '',
  dueAt: '2026-11-01T11:59:00.000Z',
  createdAt: '2026-11-01T09:00:00.000Z',
  updatedAt: '2026-11-01T09:00:00.000Z',
};

type Switches = NonNullable<Dashboard['reminderNotices']>;

// What a fresh watch notifies at noon, with the standup, haircut and plants all due.
const remindersWith = (reminderNotices: Switches, off: string[] = []) => {
  const now = Date.parse('2026-11-01T12:00:00.000Z');
  const watch = createNoticeWatch();

  watch(dashboard([]), new Set(), now);

  return watch(
    {
      ...dashboard([]),
      upcoming: { events: [haircut], home: [standup] },
      todos: [plants],
      reminderNotices,
      sidebar: { off },
    },
    new Set(),
    now,
  ).map((notice) => notice.title);
};

it('leaves out reminders the owner switched off, and Home Assistant’s on an instance that follows', () => {
  expect(remindersWith({ events: true, todos: true, homeAssistant: true })).toEqual([
    'Standup in 10 min',
    'Haircut in 25 min',
    'Water the plants is due',
  ]);
  expect(remindersWith({ events: false, todos: true, homeAssistant: true })).toEqual([
    'Water the plants is due',
  ]);
  expect(remindersWith({ events: true, todos: false, homeAssistant: true })).toEqual([
    'Standup in 10 min',
    'Haircut in 25 min',
  ]);
  expect(remindersWith({ events: true, todos: true, homeAssistant: false })).toEqual([
    'Haircut in 25 min',
    'Water the plants is due',
  ]);
});

it('sends no reminders for Calendar or Todos while Settings, Sidebar has it off', () => {
  const on = { events: true, todos: true, homeAssistant: true };

  expect(remindersWith(on, ['calendar'])).toEqual(['Water the plants is due']);
  expect(remindersWith(on, ['todos'])).toEqual(['Standup in 10 min', 'Haircut in 25 min']);
});

it('leaves synced todo and Visor event reminders to the leader, but not Home Assistant’s', () => {
  const on = { events: true, todos: true, homeAssistant: true };

  const held = (todos: boolean, events: boolean) => ({
    ...on,
    held: { todos, events, away: false },
  });

  expect(remindersWith(held(true, false))).toEqual(['Standup in 10 min', 'Haircut in 25 min']);
  expect(remindersWith(held(false, true))).toEqual([
    'Standup in 10 min',
    'Water the plants is due',
  ]);
  expect(remindersWith(held(true, true))).toEqual(['Standup in 10 min']);
});

it('tells about a fallback once for each model and reason, and again only when the reason changes', () => {
  const watch = createNoticeWatch();

  const fallback: ModelFallback = {
    source: 'cron:morning',
    label: 'Morning brief',
    view: 'cron',
    model: { provider: 'openai-codex', modelId: 'gpt-6-luna', name: 'GPT-6 Luna' },
    kind: 'refused',
    reason: 'OpenAI refused it (subscription)',
    since: '2026-11-09T08:00:00.000Z',
    ranOn: { provider: 'anthropic', modelId: 'claude-opus-5-5', name: 'Claude Opus 5.5' },
  };

  const withFallbacks = (fallbacks: ModelFallback[]) => ({
    ...dashboard([]),
    modelAvailability: { marks: [], fallbacks },
  });

  expect(watch(dashboard([]), new Set())).toEqual([]);
  expect(watch(withFallbacks([fallback]), new Set())).toEqual([
    {
      title: 'Morning brief ran on Claude Opus 5.5',
      body: 'GPT-6 Luna is unavailable: OpenAI refused it (subscription).',
      path: '/bot?q=Morning%20brief',
      tag: expect.stringContaining('model:cron:morning:openai-codex/gpt-6-luna'),
    },
  ]);
  expect(
    watch(withFallbacks([{ ...fallback, since: '2026-11-10T08:00:00.000Z' }]), new Set()),
  ).toEqual([]);

  const plan = { ...fallback, reason: 'OpenAI refused it (plan)' };

  expect(watch(withFallbacks([plan]), new Set())).toHaveLength(1);
  expect(watch(withFallbacks([plan]), new Set())).toEqual([]);

  // The default couldn't run either, so it stopped: that's news too.
  const { ranOn: _ran, ...stopped } = plan;
  const [notice] = watch(withFallbacks([stopped]), new Set());

  expect(notice?.title).toBe("Morning brief didn't run");
});

it("stays quiet for a chat another instance asked for, whose answer goes to that instance's chat", () => {
  const watch = createNoticeWatch();

  const linkedFrom = {
    instance: { url: 'https://mac.example.test', name: 'MacBook' },
    chat: { key: 'chat-origin', summary: 'Fix the login bug', path: '/chat/chat-origin' },
  };

  watch(dashboard([], [{ ...chat('chat-linked', 'running'), linkedFrom }]), new Set());

  expect(
    watch(dashboard([], [{ ...chat('chat-linked', 'waiting'), linkedFrom }]), new Set()),
  ).toEqual([]);
});

it('stays quiet for a reply that reached the owner where they asked, and speaks up if it never did', () => {
  const watch = createNoticeWatch();
  const there = { repliedThere: true } as const;

  const chats = (status: Ticket['status'], delivered: boolean) =>
    [
      { ...chat('chat-voice', status), origin: 'voice', ...(delivered ? there : {}) },
      { ...chat('chat-discord', status), origin: 'discord', ...(delivered ? there : {}) },
      // The heartbeat's chat isn't linked to Discord yet, so it pushes as it does today.
      { ...chat('chat-heartbeat', status), origin: 'heartbeat' },
    ] satisfies Ticket[];

  watch(dashboard([], chats('running', true)), new Set());

  expect(watch(dashboard([], chats('waiting', true)), new Set()).map(({ tag }) => tag)).toEqual([
    'chat-heartbeat',
  ]);

  // Discord couldn't post the reply, or Home Assistant gave up waiting: now it's news.
  expect(watch(dashboard([], chats('waiting', false)), new Set()).map(({ tag }) => tag)).toEqual([
    'chat-voice',
    'chat-discord',
  ]);
  expect(watch(dashboard([], chats('waiting', false)), new Set())).toEqual([]);
});

it("leaves a cron's report Discord has to Discord while it's connected, and pushes it otherwise, as before", () => {
  // His reply in the report's DM continues the cron's chat, which stays a cron's.
  const report = (status: Ticket['status']) => ({
    ...chat('chat-cron', status),
    origin: 'cron' as const,
    repliedThere: true as const,
  });

  const cases: [ReadonlySet<string>, string[]][] = [
    // Connected, the connector lists the chat its DM or thread talks to.
    [new Set(['chat-cron']), []],
    [new Set(), ['chat-cron']],
  ];

  for (const [quiet, tags] of cases) {
    const watch = createNoticeWatch();

    watch(dashboard([], [report('running')]), quiet);

    expect(watch(dashboard([], [report('waiting')]), quiet).map(({ tag }) => tag)).toEqual(tags);
  }
});

it('a staged card that began as a voice or Discord chat pushes like any ticket', () => {
  const watch = createNoticeWatch();
  const card = { ...item, origin: 'discord', repliedThere: true } as const;

  watch(dashboard([card]), new Set());

  expect(
    watch(dashboard([{ ...card, status: 'blocked', blocker: 'Which branch?' }]), new Set()).map(
      ({ title }) => title,
    ),
  ).toEqual(['PROJ-1 · Blocked']);
});

it('keeps a todo’s notice standing while it’s still open past its notify window', () => {
  const watch = createNoticeWatch();
  const now = Date.parse('2026-11-01T12:00:00.000Z');

  const todo = {
    id: 'todo-12345678-1234-4234-8234-123456789001',
    revision: 0,
    title: 'Water the plants',
    notes: '',
    dueAt: '2026-11-01T11:59:00.000Z',
    createdAt: '2026-11-01T09:00:00.000Z',
    updatedAt: '2026-11-01T09:00:00.000Z',
  };

  const planned = { ...dashboard([]), todos: [todo] };

  watch(dashboard([]), new Set(), now);

  const [notice] = watch(planned, new Set(), now);

  watch(planned, new Set(), now + 60 * 60_000);
  expect(watch.live().has(notice?.tag ?? '')).toBe(true);

  watch({ ...planned, todos: [] }, new Set(), now + 2 * 60 * 60_000);
  expect(watch.live().has(notice?.tag ?? '')).toBe(false);
});
