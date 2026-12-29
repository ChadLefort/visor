import { expect, it } from 'bun:test';

import { TodoInputSchema } from './todo-list';
import type { Todo } from './todo-list';
import {
  sameWords,
  todoMessage,
  todoPlace,
  todoProgress,
  todoStartKind,
  todoStartRefusal,
  todoWorkOn,
} from './todo-start';
import type { TodoConversation } from './todo-start';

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

const TASK = 'task-12345678-1234-4234-8234-123456789abc';

it('starts a local task already made, then a chosen chat, the ticket, the project, or a chat', () => {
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

it('starts in its own place unless Start sends it to another instance', () => {
  const self = 'https://here.example';
  const studio = 'https://studio.example';
  const inApp = { project: '/work/app' };
  const place = { mode: 'worktree', folder: '/work/app' } as const;

  expect(todoPlace(inApp, self)).toEqual(place);
  expect(todoPlace({ ...inApp, start: { instance: self } }, self)).toEqual(place);
  expect(todoPlace({ ...inApp, start: { instance: studio }, workflow: TASK }, self)).toEqual(place);
  expect(todoPlace({ ...inApp, start: { instance: studio } }, self)).toEqual({ mode: 'folder' });
  expect(todoPlace({ ...inApp, start: { instance: studio } }, undefined)).toEqual({
    mode: 'folder',
  });
});

it("says why Start would be refused from the todo and this instance's projects", () => {
  const projects = ['/work/app'];

  expect(todoStartRefusal(todo, projects)).toBeUndefined();
  expect(todoStartRefusal({ ...todo, completedAt: '2099-01-01T14:00:00Z' }, projects)).toBe(
    'Reopen this todo before starting it.',
  );
  expect(todoStartRefusal({ ...todo, project: '/elsewhere' }, projects)).toContain(
    "isn't a project",
  );
  expect(todoStartRefusal({ ...todo, project: '/elsewhere' })).toBeUndefined();
  expect(
    todoStartRefusal({ ...todo, workflow: TASK, workflowOn: 'https://studio.example' }, projects),
  ).toBe("This todo's staged work is on another linked instance. Start it there.");
  expect(
    todoStartRefusal({ ...todo, ticket: 'PROJ-1', project: '/elsewhere' }, projects),
  ).toBeUndefined();

  const long = { ...todo, notes: 'a'.repeat(20_000) };

  expect(todoMessage(long).length).toBeGreaterThan(20_000);
  expect(todoStartRefusal(long, projects)).toContain('20000 characters');
  expect(todoStartRefusal({ ...long, project: '/work/app' }, projects)).toBeUndefined();
  expect(todoMessage({ title: 'Call Sam', notes: '  ' })).toBe('Call Sam');
});

it('counts a todo as started while the work Start made works or waits on the owner', () => {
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

  expect(todoProgress(chat, [row('PROJ-1', 'running'), row('chat-2', 'running')])).toEqual({
    state: 'not-started',
  });
  expect(todoProgress(task, [row(TASK, 'stopped')])).toEqual({ state: 'not-started' });
  expect(todoProgress(task, [row(TASK, 'running', { archivedAt: '2099-01-01' })])).toEqual({
    state: 'not-started',
  });
  expect(todoProgress(task, [row(TASK, 'running')])).toEqual({ state: 'in-progress', key: TASK });
  expect(todoProgress(chat, [row('chat-1', 'waiting', { kind: 'chat' })])).toEqual({
    state: 'in-progress',
    key: 'chat-1',
  });
  expect(todoProgress(chat, [row('chat-0', 'waiting', { kind: 'chat' })])).toEqual({
    state: 'in-progress',
    key: 'chat-0',
  });
  expect(todoProgress(task, [row(TASK, 'approval')])).toEqual({ state: 'needs-you', key: TASK });
  expect(todoWorkOn({ workflow: TASK, workflowOn: 'https://studio.example' })).toBe(
    'https://studio.example',
  );
  expect(todoWorkOn(task)).toBeUndefined();
});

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
