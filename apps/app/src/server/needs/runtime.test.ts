import { expect, test } from 'bun:test';

import { DELIVERY_BOARD } from '@visor/shared/jira/jira-panel.fixture';

import { issue, jiraDashboard, pulls } from './needs.fixture';
import { openNeeds } from './runtime';
import type { NeedsApplication } from './runtime';

test("hands off the default board's tickets whichever board this device follows", async () => {
  const asked: (number | undefined)[] = [];

  const app = {
    sharedDashboard: { read: async () => jiraDashboard() },
    link: { linkedNow: async () => [], sharedChanged: () => {}, view: () => ({ linked: false }) },
    panels: {
      github: { readPulls: async () => pulls([]) },
      // A board this device follows has nothing to hand off; only the default board does.
      jira: () => ({
        board: async (id?: number) => {
          asked.push(id);

          return id === undefined ? [issue()] : [];
        },
      }),
    },
    jira: { readJiraBoard: async () => DELIVERY_BOARD },
    conversations: { snapshot: async () => ({ messages: [] }) },
    todos: { findTodos: async () => ({ items: [] }) },
    calendar: { listCalendars: async () => ({ calendars: [], newEvents: 'pi', errors: [] }) },
  } as unknown as NeedsApplication;

  const answer = await openNeeds(app, () => true).read();

  expect(asked).toEqual([undefined]);
  expect(answer.rows.map(({ id }) => id)).toContain('jira:PROJ-2:qa-passed');
});
