import { expect, test } from 'bun:test';

import { resetLocalTimeZone, setLocalTimeZone } from '@internationalized/date';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterContextProvider,
} from '@tanstack/react-router';
import type { LinkedPlanning as Planning } from '@visor/shared/todos/planning';
import { renderToStaticMarkup } from 'react-dom/server';

import { LinkedPlanning } from './LinkedPlanning';
import { planningKey } from './queries';

const render = (data: Planning) => {
  const client = new QueryClient();
  const router = createRouter({ routeTree: createRootRoute(), history: createMemoryHistory() });

  client.setQueryData(planningKey('chat-fixture'), data);

  try {
    return renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <RouterContextProvider router={router}>
          <LinkedPlanning conversation="chat-fixture" />
        </RouterContextProvider>
      </QueryClientProvider>,
    );
  } finally {
    client.clear();
  }
};

test('empty linked context adds no empty panel', () => {
  expect(render({ todos: [], events: [] })).toBe('');
});

// The calendar reads days in the browser's zone, which is the process's here, so both the process
// and the date library are set to it.
test('todo and event links use stable IDs and the calendar’s local date', () => {
  const zone = process.env.TZ;

  process.env.TZ = 'America/New_York';
  setLocalTimeZone('America/New_York');

  try {
    const html = render({
      todos: [
        { id: 'todo-open', title: 'Open todo', completed: false },
        { id: 'todo-done', title: 'Done todo', completed: true },
      ],
      events: [
        {
          id: 'event-timed',
          title: 'Late review',
          start: '2026-11-16T01:00:00.000Z',
          end: '2026-11-16T02:00:00.000Z',
          allDay: false,
          timeZone: 'UTC',
        },
        {
          id: 'event-day',
          title: 'Planning day',
          start: '2026-11-17',
          end: '2026-11-18',
          allDay: true,
          timeZone: 'UTC',
        },
      ],
    });

    expect(html).toContain('/todos?todo=todo-open');
    expect(html).toContain('/todos?todo=todo-done');
    expect(html).toContain('No due date');
    expect(html).toContain('Done');
    expect(html).toContain('event=event-timed');
    expect(html).toContain('date=2026-11-15');
    expect(html).toContain('date=2026-11-17');
    expect(html).toContain('All day');
  } finally {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;

    resetLocalTimeZone();
  }
});
