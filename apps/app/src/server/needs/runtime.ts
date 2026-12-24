import type { CalendarList } from '@visor/shared/calendar/calendar-sources';
import type { Message } from '@visor/shared/chats/transcript';
import type { Dashboard } from '@visor/shared/home/dashboard';
import type { JiraBoard } from '@visor/shared/jira/jira-panel';
import type { LinkView } from '@visor/shared/link/link';
import { localTimeZone } from '@visor/shared/time/time-zone';

import type { Panels } from '~/server/integrations/panel-http';
import type { DismissalSync } from '~/server/notices/dismissal-sync';
import type { TodoActions } from '~/server/todos/actions';

import type { LinkedNeedsNow } from './linked-needs';
import { createNeeds } from './service';

export type NeedsApplication = {
  sharedDashboard: { read: () => Promise<Dashboard> };
  link: {
    linkedNow: () => Promise<LinkedNeedsNow>;
    sharedChanged: () => void;
    view: () => LinkView;
  };
  panels: Pick<Panels, 'github' | 'jira'>;
  jira: { readJiraBoard: () => Promise<JiraBoard> };
  conversations: { snapshot: (key: string) => Promise<{ messages: readonly Message[] }> };
  todos: Pick<TodoActions, 'findTodos'>;
  calendar: { listCalendars: () => Promise<CalendarList> };
  notices: { dismissals: Pick<DismissalSync, 'change'> };
};

export const openNeeds = (app: NeedsApplication, ghInstalled: () => boolean) =>
  createNeeds({
    dashboard: app.sharedDashboard.read,
    linked: () => app.link.linkedNow(),
    // No caller's signal reaches these reads, since every request shares them.
    pulls: () => app.panels.github.readPulls(),
    issues: () => app.panels.jira().board(),
    board: () => app.jira.readJiraBoard(),
    gh: ghInstalled,
    todos: async (ids) => (await app.todos.findTodos(ids)).items,
    calendars: async () => (await app.calendar.listCalendars()).calendars,
    messages: async (key) => (await app.conversations.snapshot(key)).messages,
    timeZone: localTimeZone,
    self: () => {
      const view = app.link.view();

      return view.linked ? view.self : undefined;
    },
    prune: async (keys) => app.notices.dismissals.change({ remove: keys }),
    changed: () => app.link.sharedChanged(),
  });
