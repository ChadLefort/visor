import { expect, it } from 'bun:test';

import * as z from 'zod/mini';

import { MAX_LINKS } from './planning-links';
import {
  TODO_FIELDS,
  TodoInputSchema,
  todoProject,
  todoRepeatKind,
  todoRepeatSchedule,
  TodoSchema,
} from './todo-list';
import type { Todo, TodoRepeatKind } from './todo-list';
import projectCases from './todo-project.fixtures.json';
import repeatCases from './todo-repeat.fixtures.json';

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
  { conversationKeys: Array.from({ length: MAX_LINKS + 1 }, (_, i) => `PROJ-${i}`) },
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
  { asked: ['https://studio.example'] },
  { ownerWrote: true },
])('rejects invalid or unbounded todo input: %j', (fields) => {
  expect(TodoInputSchema.safeParse({ ...input, ...fields }).success).toBe(false);
});

it.each(projectCases.map((item) => [item.name, item]))('%s', (_, item) => {
  expect(todoProject(item.todo, item.jiraProjects)).toBe(item.project);
});

const repeat = (schedule: unknown) => z.parse(TODO_FIELDS.repeat, schedule);

it.each(repeatCases.kinds.map((item) => [item.kind, item]))('reads a repeat as %s', (_, item) => {
  expect<string>(todoRepeatKind(repeat(item.schedule))).toBe(item.kind);
});

it.each(repeatCases.schedules.cases.map((item) => [item.kind, item]))(
  '%s repeats from the due date',
  (_, item) => {
    const { due, current } = repeatCases.schedules;

    expect(todoRepeatSchedule(item.kind as TodoRepeatKind, due, repeat(current))).toEqual(
      repeat(item.schedule),
    );
  },
);
