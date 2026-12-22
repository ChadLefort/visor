import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { TodoEditSchema } from '@visor/shared/todos/todo-requests';
import { todo } from '@visor/shared/todos/todo.fixture';

import { linkTodoChat } from './hooks';

afterEach(() => {
  mock.restore();
});

it("links a chat by writing back every field the owner set, its Start too, and none of the server's", async () => {
  const started = {
    ...todo,
    revision: 3,
    ticket: 'PROJ-7',
    project: '/work/app',
    start: { chat: true as const, model: { provider: 'fixture', modelId: 'fixture' } },
    workflow: 'task-12345678-1234-4234-8234-123456789abc',
    series: 'todo-12345678-1234-4234-8234-123456789abd',
    started: [{ key: 'PROJ-7', at: '2026-01-02T00:00:00.000Z' }],
    asked: ['https://studio.example'],
    ownerWrote: true as const,
  };

  const fetch = spyOn(globalThis, 'fetch').mockResolvedValueOnce(Response.json(started));

  await linkTodoChat(started, 'PROJ-9', true);

  const [url, init] = fetch.mock.calls[0] ?? [];
  const requestUrl = typeof url === 'string' ? url : url instanceof URL ? url.href : url?.url;

  expect(requestUrl).toEndWith(`/api/todos/${todo.id}/edit`);
  expect(TodoEditSchema.parse(JSON.parse(typeof init?.body === 'string' ? init.body : ''))).toEqual(
    {
      title: todo.title,
      notes: todo.notes,
      ticket: 'PROJ-7',
      project: '/work/app',
      start: started.start,
      conversationKeys: ['PROJ-9'],
      revision: 3,
    },
  );
});
