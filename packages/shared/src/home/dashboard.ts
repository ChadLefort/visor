import * as z from 'zod/mini';

import { NewReleaseSchema } from '../build/new-release';
import { CalendarSourcesSchema } from '../calendar/calendar-sources';
import { chatTickets } from '../chats/chats';
import { TicketSchema } from '../chats/ticket';
import type { PullRequest, Ticket } from '../chats/ticket';
import { CronSchema } from '../crons/crons';
import { ServerAlertSchema } from '../integrations/beszel';
import { DiscordStatusSchema } from '../integrations/discord';
import { HomeAssistantStatusSchema } from '../integrations/home-assistant';
import { ModelAvailabilitySchema } from '../models/model-availability';
import { NeedDismissalSchema } from '../needs-you/needs-you-dismissals';
import { ProjectSchema, RefusedProjectSchema } from '../projects/projects';
import { SectionSchema } from '../sections/sections';
import type { SettingsValues } from '../settings/settings';
import { DictationStateSchema } from '../speech/dictation';
import { VoiceIdSchema } from '../speech/speech';
import { LocalTaskSchema } from '../tasks/local-tasks';
import { TodoSchema } from '../todos/todo-list';
import { PinSchema } from './pins';

export const JiraCandidateSchema = z.object({ key: z.string(), summary: z.string() });

/**
 * Read as the keymap and themes take them, which check each part, so one unknown action or theme
 * can't hide the whole dashboard.
 */
const UncheckedSchema = z.record(z.string(), z.unknown());

/**
 * Open work: tickets and chats not archived, and archived ones only while they run. Archived
 * conversations are counted here and read a page at a time from `/api/conversations/archived`.
 */
export const DashboardSchema = z.object({
  tickets: z.array(TicketSchema),
  chats: z.optional(z.array(TicketSchema)),
  archivedCount: z.number(),
  projects: z.optional(z.array(ProjectSchema)),
  refusedProjects: z.optional(z.array(RefusedProjectSchema)),
  pins: z.optional(z.array(PinSchema)),
  sections: z.optional(z.array(SectionSchema)),
  clearedNotices: z.optional(z.array(z.string())),
  needDismissals: z.optional(z.array(NeedDismissalSchema)),
  keybindings: z.optional(UncheckedSchema),
  vim: z.optional(z.boolean()),
  appearance: z.optional(UncheckedSchema),
  localTasks: z.optional(z.array(LocalTaskSchema)),
  /**
   * The owner's open todos in list order, and ones completed in the last week. Older completed
   * ones are read a page at a time from `/api/todos/done`.
   */
  todos: z.optional(z.array(TodoSchema)),
  doneTodos: z.number(),
  crons: z.optional(z.array(CronSchema)),
  modelAvailability: z.optional(ModelAvailabilitySchema),
  servers: z.optional(z.array(ServerAlertSchema)),
  upcoming: z.optional(CalendarSourcesSchema),
  /**
   * Which reminders notify: events and todos as the owner chose in Settings, and Home Assistant's
   * and Google's only from the instance that leads, since linked instances can share them. `held`
   * is what a linked instance leaves to the leader while the group syncs todos or the calendar.
   */
  reminderNotices: z.optional(
    z.object({
      events: z.boolean(),
      todos: z.boolean(),
      homeAssistant: z.boolean(),
      held: z.optional(z.object({ todos: z.boolean(), events: z.boolean(), away: z.boolean() })),
    }),
  ),
  sidebar: z.optional(
    z.object({ order: z.optional(z.array(z.string())), off: z.optional(z.array(z.string())) }),
  ),
  home: z.optional(
    z.object({ cards: z.optional(z.array(z.unknown())), usage: z.optional(z.unknown()) }),
  ),
  browser: z.optional(
    z.object({
      searchEngine: z.optional(z.string()),
      sections: z.optional(z.array(z.unknown())),
      favorites: z.optional(z.array(z.unknown())),
    }),
  ),
  scripts: z.optional(z.object({ folder: z.string(), names: z.array(z.string()) })),
  speech: z.optional(
    z.object({
      hearing: z.boolean(),
      speaking: z.boolean(),
      dictation: DictationStateSchema,
      listen: z.boolean(),
      voice: VoiceIdSchema,
    }),
  ),
  discord: z.optional(DiscordStatusSchema),
  homeAssistant: z.optional(HomeAssistantStatusSchema),
  jira: z.object({
    enabled: z.boolean(),
    baseline: z.boolean(),
    lastPoll: z.optional(z.string()),
    error: z.optional(z.string()),
    waiting: z.optional(z.string()),
    candidates: z.optional(z.array(JiraCandidateSchema)),
    panel: z.optional(z.boolean()),
  }),
  capabilities: z.object({ chrome: z.boolean() }),
  newRelease: z.optional(NewReleaseSchema),
});

export type Dashboard = z.infer<typeof DashboardSchema>;

export const settingsDashboardParts = (
  settings: Pick<
    SettingsValues,
    | 'sidebarOrder'
    | 'sidebarOff'
    | 'homeCards'
    | 'homeUsage'
    | 'searchEngine'
    | 'newTabSections'
    | 'browserFavorites'
  >,
): Required<Pick<Dashboard, 'sidebar' | 'home' | 'browser'>> => ({
  sidebar: { order: settings.sidebarOrder, off: settings.sidebarOff },
  home: { cards: settings.homeCards, usage: settings.homeUsage },
  browser: {
    searchEngine: settings.searchEngine,
    sections: settings.newTabSections,
    favorites: settings.browserFavorites,
  },
});

export const conversationsOf = <T>(
  dashboard: { tickets: readonly T[]; chats?: readonly T[] } | undefined,
): T[] => [...(dashboard?.tickets ?? []), ...(dashboard?.chats ?? [])];

export const withConversations = (
  dashboard: Dashboard,
  update: (item: Ticket) => Ticket,
): Dashboard => ({
  ...dashboard,
  tickets: dashboard.tickets.map(update),
  ...(dashboard.chats ? { chats: dashboard.chats.map(update) } : {}),
});

export const ticketPulls = (ticket: Pick<Ticket, 'pullRequest' | 'pullRequests'>): PullRequest[] =>
  ticket.pullRequests ?? (ticket.pullRequest ? [ticket.pullRequest] : []);

// oxlint-disable-next-line visor/comments -- a run's history can't be unlinked
/**
 * What a conversation is linked to. A Jira run's own ticket and the pull requests its finished
 * stacked parts opened are `fixed`: they're its history, so they can't be unlinked.
 */
export const linksOf = (item: Ticket) => ({
  tickets: [
    ...(item.source === 'jira' ? [{ id: item.key, fixed: true }] : []),
    ...chatTickets(item).map(({ key }) => ({ id: key, fixed: false })),
  ],
  pulls: [
    ...item.results.flatMap(({ part }) =>
      part?.pullRequest ? [{ id: part.pullRequest.url, fixed: true }] : [],
    ),
    ...ticketPulls(item).map(({ url }) => ({ id: url, fixed: false })),
  ],
});

type BoardConversations = Pick<Dashboard, 'tickets' | 'chats'>;

const linkedIds = (dashboard: BoardConversations, kind: keyof ReturnType<typeof linksOf>) =>
  new Set(conversationsOf(dashboard).flatMap((item) => linksOf(item)[kind].map(({ id }) => id)));

export const linkedPullUrls = (dashboard: BoardConversations) => linkedIds(dashboard, 'pulls');

export const linkedTicketKeys = (dashboard: BoardConversations) => [
  ...linkedIds(dashboard, 'tickets'),
];
