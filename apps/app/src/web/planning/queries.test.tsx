import { afterEach, expect, mock, spyOn, test } from 'bun:test';

import { QueryClient, QueryClientProvider, QueryObserver } from '@tanstack/react-query';
import { renderToStaticMarkup } from 'react-dom/server';

import { fixtureEvent } from '~/web/calendar/event.fixture';
import { useCalendarAction } from '~/web/calendar/hooks';
import { useCreateChat } from '~/web/chats/hooks';
import { useCronAction } from '~/web/crons/hooks';
import { useDeleteTodo, useTodoActions } from '~/web/todos/hooks';

import { planningKey } from './queries';

const mount = <T,>(client: QueryClient, hook: () => T): T => {
  let value: T | undefined;

  const Probe = () => {
    value = hook();

    return null;
  };

  renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <Probe />
    </QueryClientProvider>,
  );

  if (!value) throw new Error('Hook did not render.');

  return value;
};

afterEach(() => mock.restore());

test('a calendar mutation waits for active planning data to refresh', async () => {
  spyOn(globalThis, 'fetch').mockResolvedValue(Response.json(fixtureEvent));

  const client = new QueryClient();
  const key = planningKey('chat-fixture');
  const entered = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  let settled = false;

  client.setQueryData(key, { todos: [], events: [] });

  const observer = new QueryObserver(client, {
    queryKey: key,
    staleTime: Infinity,
    queryFn: async () => {
      entered.resolve();
      await release.promise;

      return { todos: [], events: [fixtureEvent] };
    },
  });

  const stop = observer.subscribe(() => {});

  const mutation = mount(client, useCalendarAction)
    .mutateAsync({
      action: 'edit',
      id: fixtureEvent.id,
      revision: fixtureEvent.revision,
      input: fixtureEvent,
    })
    .then(() => {
      settled = true;
    });

  try {
    await entered.promise;
    // oxlint-disable-next-line visor/test-sleeps -- gives the mutation a turn to settle early, which no event can show it did not
    await Bun.sleep(0);
    expect(settled).toBe(false);
    release.resolve();
    await mutation;
    expect(client.getQueryData(key)).toEqual({ todos: [], events: [fixtureEvent] });
  } finally {
    release.resolve();
    await mutation;
    stop();
    client.clear();
  }
});

test('planning mutations invalidate every cached conversation without discarding its data', async () => {
  spyOn(globalThis, 'fetch').mockImplementation(
    Object.assign(async () => Response.json({ key: 'chat-new' }), { preconnect: fetch.preconnect }),
  );

  const client = new QueryClient();
  const keys = [planningKey('chat-one'), planningKey('chat-two')];
  const cached = { todos: [], events: [] };

  const mutate = [
    () =>
      mount(client, useCalendarAction).mutateAsync({
        action: 'delete',
        id: fixtureEvent.id,
        revision: 0,
      }),
    () => mount(client, useCronAction).mutateAsync({ action: 'delete', id: 'cron-one' }),
    () =>
      mount(client, () => useTodoActions('todo-one')).mutateAsync({
        action: 'complete',
        input: { revision: 0 },
      }),
    () => mount(client, () => useDeleteTodo('todo-one')).mutateAsync({ revision: 0 }),
    () =>
      mount(client, () => useCreateChat(() => {})).mutateAsync({
        input: {
          content: 'Hello',
          images: [],
          mode: 'folder',
          planningSource: { kind: 'event', id: fixtureEvent.id },
        },
      }),
  ];

  try {
    for (const run of mutate) {
      for (const key of keys) client.setQueryData(key, cached);

      await run();

      for (const key of keys) {
        expect(client.getQueryState(key)?.isInvalidated).toBe(true);
        expect(client.getQueryData(key)).toEqual(cached);
      }
    }
  } finally {
    client.clear();
  }
});
