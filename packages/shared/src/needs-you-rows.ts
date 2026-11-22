// Needs you as the server lists it, for the web app and simple clients like the iPhone app alike.
import * as z from 'zod/mini';

import type { Dashboard } from './dashboard';
import { type LinkedNow, LinkMemberSchema } from './link';
import { type NeedsYouItem, NeedsYouItemSchema } from './needs-you';
import { NeedDismissalInputSchema, NeedDismissalSchema } from './needs-you-dismissals';
import { priorityItems, remoteItems, RemoteItemSchema } from './priority';
import { signature } from './signature';
import { TicketSchema } from './types';

/** What `GET /api/needs` and its stream take: the client's IANA zone; anything else means the server's. */
export const NeedsQuerySchema = z.object({
  timeZone: z.catch(z.optional(z.string().check(z.maxLength(100))), undefined),
});

/**
 * A linked instance's own Needs you rows, which it sends beside what it has on now: none it has from
 * other instances. Older instances leave them out, and a list this one can't read shares nothing
 * rather than losing the instance's conversations.
 */
export const SharedNeedsSchema = z.object({
  needs: z.catch(z.optional(z.array(NeedsYouItemSchema)), undefined),
});

export type SharedNeeds = z.infer<typeof SharedNeedsSchema>;

/** Each other linked instance with what it has on now and the Needs you rows it shares. */
export type LinkedNeedsNow = (LinkedNow[number] & { needs?: NeedsYouItem[] })[];

export const NEED_ROW_KINDS = [
  'approval',
  'question',
  'review',
  'event',
  'todo',
  'blocked',
  'completed',
  'other',
] as const;

/** What each Needs you action's id says to do; a reply's is `reply:` and the answer's place. */
export const NEED_ACTIONS = {
  approve: 'approve',
  reply: 'reply:',
  snooze: 'snooze',
  done: 'done',
  dismiss: 'dismiss',
} as const;

/** The event `GET /api/needs/events` sends the whole of Needs you in, each time it changes. */
export const NEEDS_EVENT = 'needs';

/** How long a row's Snooze puts its conversation aside. */
export const NEED_SNOOZE_SECONDS = 60 * 60;

export const NeedActionSchema = z.object({
  /** One of `NEED_ACTIONS`. */
  id: z.string(),
  label: z.string(),
  primary: z.optional(z.boolean()),
  /** A reply's whole answer, to send as the owner's message. */
  answer: z.optional(z.string()),
  /** What a dismiss stores, in the client's time zone. */
  dismissal: z.optional(NeedDismissalInputSchema),
});

export type NeedAction = z.infer<typeof NeedActionSchema>;

/** What a row is about: a Needs you item, or a conversation here or on a linked instance. */
export const NeedSourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('need'), need: NeedsYouItemSchema }),
  z.object({ kind: z.literal('item'), item: TicketSchema }),
  z.object({ kind: z.literal('linked'), item: RemoteItemSchema }),
]);

export const NeedRowSchema = z.object({
  /** The row's key, as the web lists it. */
  id: z.string(),
  kind: z.enum(NEED_ROW_KINDS),
  title: z.string(),
  /** The ticket or label it leads with, when it has one. */
  ref: z.optional(z.string()),
  /** What it needs, in plain words. */
  detail: z.string(),
  /** When a conversation last moved. */
  at: z.optional(z.string()),
  /** The conversation on this instance a tap opens. */
  conversation: z.optional(z.string()),
  /** The page a tap opens for anything else, like `/github/<owner>/<repo>/pull/<number>`. */
  page: z.optional(z.string()),
  /** The linked instance it waits on, or that listed it. */
  instance: z.optional(LinkMemberSchema),
  /** A linked instance's conversation it's about, by its key there. */
  linkedKey: z.optional(z.string()),
  /** A todo due on an earlier day, as its words also say. */
  overdue: z.optional(z.literal(true)),
  actions: z.array(NeedActionSchema),
  source: NeedSourceSchema,
});

export type NeedRow = z.infer<typeof NeedRowSchema>;

export const NeedsSchema = z.object({
  /** What's starting or due, this instance's agents, linked instances' agents, then the rest. */
  rows: z.array(NeedRowSchema),
  /** The dismissals still hiding something, for Show dismissed. */
  dismissed: z.array(NeedDismissalSchema),
  /** Keys of dismissals that no longer hide anything, for the web to prune. */
  stale: z.array(z.string()),
  /** Whether a source the rows come from hasn't answered yet, so no rows isn't yet all clear. */
  loading: z.boolean(),
  /** `needsRevision` of what the rows were made from. */
  revision: z.string(),
});

export type Needs = z.infer<typeof NeedsSchema>;

/**
 * What Needs you reads from the dashboard and the linked instances, as one key: it changes when a
 * conversation starts or stops waiting on the owner, or a dismissal, event, todo, view, model or
 * server does, and not for every token of a reply.
 */
export const needsRevision = (dashboard: Dashboard, linked: LinkedNow, now: number) =>
  signature(
    JSON.stringify({
      // Only which conversations wait: a handoff their rows already show leaves it to them.
      waiting: [
        ...priorityItems(dashboard, now).waiting.map(({ key }) => key),
        ...priorityItems({ tickets: remoteItems(linked) }, now).waiting.map(
          ({ instance, key }) => `${instance.url}:${key}`,
        ),
      ].sort(),
      dismissals: dashboard.needDismissals,
      upcoming: dashboard.upcoming,
      todos: dashboard.todos,
      off: dashboard.sidebar?.off,
      fallbacks: dashboard.modelAvailability?.fallbacks,
      servers: dashboard.servers,
      jira: Boolean(dashboard.jira.panel),
    }),
  );
