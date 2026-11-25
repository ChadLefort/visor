import type { Dashboard } from '@visor/shared/dashboard';
import type { JiraBoard } from '@visor/shared/jira-panel';
import type { LinkView } from '@visor/shared/link';
import type { LinkedNeedsNow } from '@visor/shared/linked-needs';
import type { Message } from '@visor/shared/types';

import { machineTimeZone } from '@/server/chats/day-chats';
import type { Panels } from '@/server/integrations/panel-http';
import type { TodoActions } from '@/server/todos/actions';

import { createNeeds } from './service';

/** The parts of Visor Needs you reads, each the app's own. */
export type NeedsApplication = {
  dashboard: () => Promise<Dashboard>;
  link: { linkedNow: () => Promise<LinkedNeedsNow>; view: () => LinkView };
  panels: Pick<Panels, 'github' | 'jira'>;
  jira: { readJiraBoard: () => Promise<JiraBoard> };
  conversations: { snapshot: (key: string) => Promise<{ messages: readonly Message[] }> };
  todos: Pick<TodoActions, 'findTodos'>;
};

export const openNeeds = (app: NeedsApplication, ghInstalled: () => boolean) =>
  createNeeds({
    dashboard: app.dashboard,
    linked: () => app.link.linkedNow(),
    // No caller's signal reaches these reads, since every request shares them.
    pulls: () => app.panels.github.readPulls(),
    issues: () => app.panels.jira().board(),
    board: () => app.jira.readJiraBoard(),
    gh: ghInstalled,
    todos: async (ids) => (await app.todos.findTodos(ids)).items,
    messages: async (key) => (await app.conversations.snapshot(key)).messages,
    timeZone: machineTimeZone,
    self: () => {
      const view = app.link.view();

      return view.linked ? view.self : undefined;
    },
  });
