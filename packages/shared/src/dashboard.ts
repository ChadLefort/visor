import * as z from 'zod/mini';

import { CalendarSourcesSchema } from './calendar-sources';
import { CronSchema } from './crons';
import { ServerAlertSchema } from './integrations/beszel';
import { DiscordStatusSchema } from './integrations/discord';
import { HomeAssistantStatusSchema } from './integrations/home-assistant';
import { ModelAvailabilitySchema } from './models/model-availability';
import { NeedDismissalSchema } from './needs-you-dismissals';
import { PinSchema } from './pins';
import { VoiceIdSchema } from './speech';
import { LocalTaskSchema } from './tasks/local-tasks';
import { TodoSchema } from './todo-list';
import {
  ProjectSchema,
  type PullRequest,
  RefusedProjectSchema,
  type Ticket,
  TicketSchema,
} from './types';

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
  /** Every archived conversation, chats and tickets. */
  archivedCount: z.number(),
  projects: z.optional(z.array(ProjectSchema)),
  /** Stored projects nothing may work in, shown in Settings, Projects for the owner to remove. */
  refusedProjects: z.optional(z.array(RefusedProjectSchema)),
  /** Chats, tickets and projects kept at the top of the sidebar, in the order they were pinned. */
  pins: z.optional(z.array(PinSchema)),
  /** Notice ids the owner cleared from the notifications list. */
  clearedNotices: z.optional(z.array(z.string())),
  /** Needs you rows the owner dismissed or asked not to be shown, newest first. */
  needDismissals: z.optional(z.array(NeedDismissalSchema)),
  /** The owner's changes to the app's keys, read through `parseKeybindings`. */
  keybindings: z.optional(UncheckedSchema),
  /** Whether the owner keeps Vim mode on, on every device. */
  vim: z.optional(z.boolean()),
  /** The theme the owner picked and the ones they made, read through `parseAppearance`. */
  appearance: z.optional(UncheckedSchema),
  localTasks: z.optional(z.array(LocalTaskSchema)),
  /**
   * The owner's open todos in list order, and ones completed in the last week. Older completed
   * ones are read a page at a time from `/api/todos/done`.
   */
  todos: z.optional(z.array(TodoSchema)),
  /** Every completed todo, the ones carried here and the older ones. */
  doneTodos: z.number(),
  crons: z.optional(z.array(CronSchema)),
  /** Models that can't run, and what fell back to the default model or stopped because of them. */
  modelAvailability: z.optional(ModelAvailabilitySchema),
  /** Beszel's systems that are down and disks that are full, once Beszel is connected. */
  servers: z.optional(z.array(ServerAlertSchema)),
  /** Every calendar's events from yesterday through tomorrow, for what's starting soon. */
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
  /** The rail's order and the views turned off in Settings, Sidebar, read through `sidebarLayout`. */
  sidebar: z.optional(
    z.object({ order: z.optional(z.array(z.string())), off: z.optional(z.array(z.string())) }),
  ),
  /** Home's cards as saved in Settings, read through `homeCardsOf`; no cards means the default. */
  home: z.optional(z.object({ cards: z.optional(z.array(z.unknown())) })),
  /** The owner's scripts folder and the scripts in it, which crons and general chats can run. */
  scripts: z.optional(z.object({ folder: z.string(), names: z.array(z.string()) })),
  /** Whether Whisper can hear recordings and Piper can read replies aloud. */
  speech: z.optional(
    z.object({
      hearing: z.boolean(),
      speaking: z.boolean(),
      listen: z.boolean(),
      voice: VoiceIdSchema,
    }),
  ),
  /** Present once a Discord bot token is saved in Settings. */
  discord: z.optional(DiscordStatusSchema),
  /** Present once Home Assistant's address and token are saved. */
  homeAssistant: z.optional(HomeAssistantStatusSchema),
  jira: z.object({
    enabled: z.boolean(),
    baseline: z.boolean(),
    lastPoll: z.optional(z.string()),
    error: z.optional(z.string()),
    /** Why a ticket the last poll saw waits to start, like a Jira key with no project linked. */
    waiting: z.optional(z.string()),
    candidates: z.optional(z.array(JiraCandidateSchema)),
    /** A Jira API token is set, so the Jira view can read issues. */
    panel: z.optional(z.boolean()),
  }),
  capabilities: z.object({ chrome: z.boolean() }),
});

export type Dashboard = z.infer<typeof DashboardSchema>;

export const conversationsOf = <T>(
  dashboard: { tickets: readonly T[]; chats?: readonly T[] } | undefined,
): T[] => [...(dashboard?.tickets ?? []), ...(dashboard?.chats ?? [])];

/** A conversation's pull requests, in order; an older ticket with only its current one lists that. */
export const ticketPulls = (ticket: Pick<Ticket, 'pullRequest' | 'pullRequests'>): PullRequest[] =>
  ticket.pullRequests ?? (ticket.pullRequest ? [ticket.pullRequest] : []);

/** Every pull request a conversation points at or finished a part on. */
export const linkedPullUrls = (dashboard: Dashboard) =>
  new Set(
    conversationsOf(dashboard).flatMap((item) => [
      ...item.results.flatMap((result) => result.part?.pullRequest?.url ?? []),
      ...ticketPulls(item).map((pull) => pull.url),
    ]),
  );
