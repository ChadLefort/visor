import { useQuery } from '@tanstack/react-query';
import type { Dashboard } from '@visor/shared/dashboard';
import { serverNeeds } from '@visor/shared/integrations/beszel';
import { modelNeeds } from '@visor/shared/models/model-availability';
import { type NeedsYouItem, needsYouItems } from '@visor/shared/needs-you';
import {
  activeDismissals,
  type NeedDismissal,
  staleDismissals,
  undismissedNeeds,
} from '@visor/shared/needs-you-dismissals';
import type { Todo } from '@visor/shared/todo-list';
import { sidebarLayout, viewById } from '@visor/shared/views';

import { useDashboardPart } from '@/web/data/dashboard';
import { pullsOptions } from '@/web/github/queries';
import { useLinkedNow } from '@/web/instances/useInstances';
import { boardIssuesOptions } from '@/web/jira/queries';
import { useDefaultJiraBoard } from '@/web/jira/useJiraBoard';
import { browserTimeZone } from '@/web/shared/time-zone';
import { useNow } from '@/web/shared/useNow';
import { type AttentionItem, isRemote, linkedRowKey } from '@/web/tickets/attention';
import { priorityItems } from '@/web/tickets/filters';
import { useTodoLookup } from '@/web/todos/data';
import { useViews } from '@/web/views/useViews';

import { useLinkedItems } from './linked-items';
import { useDismissNeed } from './need-dismissals';

/** One row of Needs you: an agent's conversation here or on a linked instance, or anything else. */
export type Need =
  | { kind: 'need'; id: string; need: NeedsYouItem }
  | { kind: 'item'; id: string; item: AttentionItem };

/** An event about to start or a due to-do, which leads Needs you and never waits behind Show more. */
export const timely = (need: NeedsYouItem) => need.kind === 'event' || need.kind === 'todo';

const fromNeed = (need: NeedsYouItem): Need => ({ kind: 'need', id: need.id, need });

/** An agent's row as a need, for a list that mixes them. */
export const fromItem = (item: AttentionItem): Need => ({
  kind: 'item',
  id: isRemote(item) ? linkedRowKey(item) : item.key,
  item,
});

type CalendarParts = Pick<Dashboard, 'upcoming' | 'todos' | 'sidebar'>;

/** What starting events and due to-dos are read from, for Needs you and its reminders alike. */
export const calendarNeedsInput = ({ upcoming, todos, sidebar }: CalendarParts, now: number) => ({
  sources: upcoming,
  todos,
  now,
  timeZone: browserTimeZone(),
  off: sidebarLayout(sidebar).off,
});

const calendarParts = ({ upcoming, todos, sidebar }: Dashboard): CalendarParts => ({
  upcoming,
  todos,
  sidebar,
});

// Only what Needs you shows, so archiving or snoozing elsewhere leaves it as it was.
const agentItems = (dashboard: Dashboard, now: number) => {
  const { waiting, working } = priorityItems(dashboard, now);

  return { waiting, working };
};

const NO_AGENTS = { waiting: [], working: [] };

// The to-dos dismissals name, by their subject `todo:<id>`.
const todoSubjects = (dismissals: readonly { subject: string }[] | undefined) =>
  (dismissals ?? []).flatMap(({ subject }) =>
    subject.startsWith('todo:') ? [subject.slice('todo:'.length)] : [],
  );

const NO_CALENDAR: CalendarParts = { upcoming: undefined, todos: undefined, sidebar: undefined };

type StaleSources = Omit<Parameters<typeof staleDismissals>[1], 'todos'> & {
  loaded: boolean;
  /** The dashboard's to-dos, or undefined until it's read. */
  todos: Todo[] | undefined;
  now: number;
};

/**
 * Dismissals that no longer hide anything, once every source has answered. A dismissed to-do the
 * dashboard doesn't carry, as one done long ago, is asked about by id, so only one that's deleted
 * counts as gone.
 */
const useStaleDismissals = (
  dismissals: NeedDismissal[] | undefined,
  { loaded, todos, now, ...sources }: StaleSources,
) => {
  const dismissedTodos = useTodoLookup(todos, todoSubjects(dismissals));

  if (!loaded || !dismissedTodos.settled) return [];

  return staleDismissals(
    dismissals,
    { ...sources, todos: [...(todos ?? []), ...dismissedTodos.items] },
    now,
  );
};

/**
 * The GitHub and Jira views' own reads, only where the rail offers those views, and whether a read
 * Needs you lists from hasn't answered or failed yet, so having no rows isn't yet all clear. Linked
 * instances settle too: the server gives up on one that doesn't answer and says so.
 */
const useOtherReads = (gh: boolean, jira: boolean, upcoming: CalendarParts['upcoming']) => {
  const linked = useLinkedNow();
  const pulls = useQuery({ ...pullsOptions, enabled: gh });
  // The default board's, not this device's pick, since dismissals are shared across devices.
  const board = useQuery({ ...boardIssuesOptions(), enabled: jira });

  return {
    // Only the data and whether it's still coming, so a fresh query result with the same data
    // leaves Needs you as it was.
    pulls: pulls.data,
    board: board.data,
    // A read that isn't asked for, like one a page turned off, isn't coming.
    loading:
      linked.isLoading ||
      (gh && pulls.isLoading) ||
      (jira && board.isLoading) ||
      upcoming?.reading === true,
  };
};

/**
 * Everything Needs you shows, for the sidebar and Home alike: this backend's and linked instances'
 * agents by what they need, then events starting soon and due to-dos, Jira handoffs, the owner's PRs
 * and review requests, from the GitHub and Jira views' own reads and only where the rail offers
 * those views. Neither read failing hides anything else. Each part is its own read of the dashboard,
 * so a change elsewhere in it leaves Needs you as it was. The sidebar, Home and the top bar all
 * count `all`, so they always agree. Rows the owner dismissed are left out of all of them and listed
 * in `dismissed`.
 */
export const useNeeds = () => {
  const now = useNow();

  // Read with the clock, so a snooze that ends shows its conversation again.
  const priority = useDashboardPart((dashboard) => agentItems(dashboard, now)).data ?? NO_AGENTS;

  const remote = useLinkedItems();
  const read = useDashboardPart(calendarParts).data;
  const calendar = read ?? NO_CALENDAR;
  const fallbacks = useDashboardPart((dashboard) => dashboard.modelAvailability?.fallbacks).data;
  const servers = useDashboardPart((dashboard) => dashboard.servers).data;
  const views = useViews();
  const gh = views.shown(viewById('github'));
  const jira = views.shown(viewById('jira'));
  const { pulls, board, loading } = useOtherReads(gh, jira, calendar.upcoming);
  const lanes = useDefaultJiraBoard();
  const attentionKeys = new Set(priority.waiting.map((item) => item.key));

  const dismissals = useDashboardPart((dashboard) => dashboard.needDismissals).data;

  const needs = {
    pulls: gh ? pulls : undefined,
    // Without Jira there's no board to wait for; with it, an unread board isn't an empty one.
    issues: jira ? board : [],
    board: lanes,
    calendar: calendarNeedsInput(calendar, now),
  };

  // What runs on its own and fell back to the default model, or stopped, leads the handoffs, then
  // servers that are down or full.
  const every = [
    ...modelNeeds(fallbacks),
    ...serverNeeds(servers),
    ...needsYouItems({
      ...needs,
      shown: new Set([...attentionKeys, ...remote.waiting.map((item) => item.key)]),
    }),
  ];

  const handoffs = undismissedNeeds(every, dismissals, now);

  const stale = useStaleDismissals(dismissals, {
    needs,
    pulls: gh ? pulls : undefined,
    issues: jira ? board : undefined,
    // A source still loading hasn't changed its rows, so pruning waits for every one shown.
    loaded: (!gh || pulls !== undefined) && (!jira || board !== undefined),
    todos: read && (read.todos ?? []),
    now,
  });

  const dismissed = activeDismissals(dismissals, now).filter(({ key }) => !stale.includes(key));
  const { dismiss } = useDismissNeed();

  // In the sidebar's order: what's starting or due, the agents' rows here and on linked instances,
  // then Jira handoffs and pull requests.
  const all = [
    ...handoffs.filter(timely).map(fromNeed),
    ...priority.waiting.map(fromItem),
    ...remote.waiting.map(fromItem),
    ...handoffs.filter((need) => !timely(need)).map(fromNeed),
  ];

  return {
    priority,
    remote,
    attentionKeys,
    handoffs,
    all,
    loading,
    dismissed,
    stale,
    dismiss,
  };
};
