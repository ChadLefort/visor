import { expect, it } from 'bun:test';

import {
  sameWords,
  type Todo,
  type TodoConversation,
  TodoInputSchema,
  todoMessage,
  todoProgress,
  TodoSchema,
  todoStartKind,
  todoStartRefusal,
  todoWorkOn,
} from './todo-list';

const todo: Todo = {
  id: 'todo-12345678-1234-4234-8234-123456789abc',
  revision: 0,
  title: 'Water the plants',
  notes: '',
  createdAt: '2099-01-01T00:00:00Z',
  updatedAt: '2099-01-01T00:00:00Z',
};

const input = { title: todo.title, notes: todo.notes };

const AT = '2099-01-01T00:00:00Z';

it('accepts optional dates, repeats and bounded links', () => {
  expect(TodoInputSchema.parse(input)).toEqual(input);
  expect(
    TodoInputSchema.parse({
      ...input,
      dueAt: '2099-01-01T09:00:00-05:00',
      timeZone: 'America/New_York',
      repeat: { kind: 'weekly', days: [1, 3], times: ['09:00'] },
      conversationKeys: ['PROJ-123', 'chat-12345678-1234-4234-8234-123456789abc'],
      urls: ['https://example.test/notes'],
    }),
  ).toMatchObject({ conversationKeys: ['PROJ-123', 'chat-12345678-1234-4234-8234-123456789abc'] });
  expect(
    TodoSchema.safeParse({
      ...todo,
      completedAt: '2099-01-01T14:00:00Z',
      workflow: 'task-12345678-1234-4234-8234-123456789abc',
    }).success,
  ).toBe(true);
});

it.each([
  { title: '   ' },
  { notes: 'a'.repeat(30_001) },
  { dueAt: '2099-02-30T09:00:00Z' },
  { dueAt: '2099-01-01T09:00:00' },
  { dueAt: 'tomorrow' },
  { timeZone: 'not/a-zone' },
  { repeat: { kind: 'once', at: '2099-01-01T09:00' } },
  { repeat: { kind: 'weekly', days: [1], times: ['09:00'] } },
  { dueAt: '2099-01-01T09:00:00Z', repeat: { kind: 'interval', every: 24, unit: 'hours' } },
  { conversationKeys: ['../../secrets'] },
  { conversationKeys: ['PROJ-123', 'PROJ-123'] },
  { conversationKeys: Array.from({ length: 33 }, (_, i) => `PROJ-${i}`) },
  { urls: ['not a URL'] },
  { urls: ['javascript:alert(1)'] },
  { urls: ['file:///etc/passwd'] },
  { urls: ['https://owner:secret@example.test/'] },
  { urls: ['https://example.test/', 'https://example.test/'] },
  { urls: Array.from({ length: 21 }, (_, i) => `https://example.test/${i}`) },
  { urls: [`https://example.test/${'a'.repeat(2048)}`] },
  { completedAt: '2099-01-01T00:00:00Z' },
  { workflow: 'task-12345678-1234-4234-8234-123456789abc' },
  { ticket: 'proj-1' },
  { project: 'relative/path' },
  { start: { chat: false } },
  { start: { model: { provider: 'fixture' } } },
  { start: { instance: 'http://other.example' } },
  { started: [{ key: 'chat-1', at: AT }] },
  { asked: ['https://cake.example'] },
  { ownerWrote: true },
])('rejects invalid or unbounded to-do input: %j', (fields) => {
  expect(TodoInputSchema.safeParse({ ...input, ...fields }).success).toBe(false);
});

const TASK = 'task-12345678-1234-4234-8234-123456789abc';

it('starts a Board task already made, then a chosen chat, the ticket, the project, or a chat', () => {
  const linked = { ticket: 'PROJ-1', project: '/work/app' };

  expect(todoStartKind({ ...linked, workflow: TASK, start: { chat: true } })).toBe('project');
  expect(todoStartKind({ ...linked, start: { chat: true } })).toBe('chat');
  expect(todoStartKind(linked)).toBe('ticket');
  expect(todoStartKind({ project: '/work/app' })).toBe('project');
  expect(todoStartKind({})).toBe('chat');
  expect(
    TodoInputSchema.parse({ ...input, ...linked, start: { workflow: 'build', chat: true } }),
  ).toMatchObject({ ...linked, start: { workflow: 'build', chat: true } });
});

it("says why Start would be refused from the to-do and this instance's projects", () => {
  const projects = ['/work/app'];

  expect(todoStartRefusal(todo, projects)).toBeUndefined();
  expect(todoStartRefusal({ ...todo, completedAt: '2099-01-01T14:00:00Z' }, projects)).toBe(
    'Reopen this to-do before starting it.',
  );
  expect(todoStartRefusal({ ...todo, project: '/elsewhere' }, projects)).toContain(
    "isn't a project",
  );
  // Another instance's projects are its own to check.
  expect(todoStartRefusal({ ...todo, project: '/elsewhere' })).toBeUndefined();
  // A ticket starts in the projects its Jira key links, whatever the to-do names.
  expect(
    todoStartRefusal({ ...todo, ticket: 'PROJ-1', project: '/elsewhere' }, projects),
  ).toBeUndefined();

  const long = { ...todo, notes: 'a'.repeat(20_000) };

  expect(todoMessage(long).length).toBeGreaterThan(20_000);
  expect(todoStartRefusal(long, projects)).toContain('20000 characters');
  expect(todoStartRefusal({ ...long, project: '/work/app' }, projects)).toBeUndefined();
  expect(todoMessage({ title: 'Call Sam', notes: '  ' })).toBe('Call Sam');
});

it('counts a to-do as started while the work Start made works or waits on the owner', () => {
  const row = (key: string, status: TodoConversation['status'], more = {}): TodoConversation => ({
    key,
    status,
    kind: 'coding',
    ...more,
  });

  const chat = {
    ...todo,
    conversationKeys: ['chat-2'],
    ticket: 'PROJ-1',
    started: [
      { key: 'chat-0', at: AT },
      { key: 'chat-1', at: AT },
    ],
  };

  const task = { ...todo, workflow: TASK, started: [{ key: TASK, at: AT }] };

  // Only what Start made counts, not a chat or ticket linked by hand.
  expect(todoProgress(chat, [row('PROJ-1', 'running'), row('chat-2', 'running')])).toEqual({
    state: 'not-started',
  });
  expect(todoProgress(task, [row(TASK, 'stopped')])).toEqual({ state: 'not-started' });
  expect(todoProgress(task, [row(TASK, 'running', { archivedAt: '2099-01-01' })])).toEqual({
    state: 'not-started',
  });
  expect(todoProgress(task, [row(TASK, 'running')])).toEqual({ state: 'in-progress', key: TASK });
  // An idle chat is still going, an earlier run as much as the last; one that waits says so.
  expect(todoProgress(chat, [row('chat-1', 'waiting', { kind: 'chat' })])).toEqual({
    state: 'in-progress',
    key: 'chat-1',
  });
  expect(todoProgress(chat, [row('chat-0', 'waiting', { kind: 'chat' })])).toEqual({
    state: 'in-progress',
    key: 'chat-0',
  });
  expect(todoProgress(task, [row(TASK, 'approval')])).toEqual({ state: 'needs-you', key: TASK });
  // A Board task on another instance reads that instance's conversations.
  expect(todoWorkOn({ workflow: TASK, workflowOn: 'https://cake.example' })).toBe(
    'https://cake.example',
  );
  expect(todoWorkOn(task)).toBeUndefined();
});

// Title and notes pairs, and whether they say the same: spacing never counts, words always do.
const SAME_WORDS_CASES: [Pick<Todo, 'title' | 'notes'>, Pick<Todo, 'title' | 'notes'>, boolean][] =
  [
    [{ title: 'Plan it', notes: '' }, { title: 'Plan it', notes: '' }, true],
    [{ title: 'Plan  it', notes: '' }, { title: 'Plan it', notes: '' }, true],
    [{ title: ' Plan it\t', notes: '' }, { title: 'Plan it', notes: '' }, true],
    [{ title: 'Plan it', notes: 'One\n\ntwo' }, { title: 'Plan it', notes: 'One two' }, true],
    [{ title: 'Plan it', notes: 'One\r\ntwo\n' }, { title: 'Plan it', notes: 'One\ntwo' }, true],
    [{ title: 'Plan it', notes: ' One two' }, { title: 'Plan it', notes: 'One two' }, true],
    [{ title: 'Plan it', notes: '   ' }, { title: 'Plan it', notes: '' }, true],
    [{ title: 'Plan it', notes: '' }, { title: 'Plan it now', notes: '' }, false],
    [{ title: 'Plan it', notes: 'One two' }, { title: 'Plan it', notes: 'Onetwo' }, false],
    [{ title: 'Plan it', notes: 'One' }, { title: 'Plan it', notes: 'one' }, false],
    [{ title: 'Plan it', notes: 'One' }, { title: 'One', notes: 'Plan it' }, false],
  ];

it.each(SAME_WORDS_CASES)('reads %j and %j as the same words: %p', (a, b, same) => {
  expect(sameWords(a, b)).toBe(same);
  expect(sameWords(b, a)).toBe(same);
});

it('runs staged work for a workflow chosen without a ticket or project', () => {
  expect(todoStartKind({ start: { workflow: 'build' } })).toBe('project');
  expect(todoStartKind({ start: { workflow: 'build', chat: true } })).toBe('chat');
});
