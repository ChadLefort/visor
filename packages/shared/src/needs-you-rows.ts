import * as z from 'zod/mini';

import type { Dashboard } from './dashboard';
import { type LinkedNow, LinkMemberSchema } from './link';
import { NeedsYouItemSchema } from './needs-you';
import { NeedDismissalInputSchema, NeedDismissalSchema } from './needs-you-dismissals';
import { priorityItems, remoteItems, RemoteItemSchema } from './priority';
import { signature } from './signature';
import { TicketSchema } from './types';

/** What `GET /api/needs` and its stream take: the client's IANA zone; anything else means the server's. */
export const NeedsQuerySchema = z.object({
  timeZone: z.catch(z.optional(z.string().check(z.maxLength(100))), undefined),
});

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

export const NEEDS_EVENT = 'needs';

export const NEED_SNOOZE_SECONDS = 60 * 60;

export const NeedActionSchema = z.object({
  id: z.string(),
  label: z.string(),
  primary: z.optional(z.boolean()),
  answer: z.optional(z.string()),
  /** The stage an approve starts, which the approval names back so a later one isn't started. */
  stage: z.optional(z.string()),
  dismissal: z.optional(NeedDismissalInputSchema),
});

export type NeedAction = z.infer<typeof NeedActionSchema>;

export const NeedSourceSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('need'), need: NeedsYouItemSchema }),
  z.object({ kind: z.literal('item'), item: TicketSchema }),
  z.object({ kind: z.literal('linked'), item: RemoteItemSchema }),
]);

export const NeedRowSchema = z.object({
  id: z.string(),
  kind: z.enum(NEED_ROW_KINDS),
  title: z.string(),
  ref: z.optional(z.string()),
  detail: z.string(),
  at: z.optional(z.string()),
  conversation: z.optional(z.string()),
  page: z.optional(z.string()),
  instance: z.optional(LinkMemberSchema),
  linkedKey: z.optional(z.string()),
  overdue: z.optional(z.literal(true)),
  actions: z.array(NeedActionSchema),
  source: NeedSourceSchema,
});

export type NeedRow = z.infer<typeof NeedRowSchema>;

export const NeedsSchema = z.object({
  /** What's starting or due, this instance's agents, linked instances' agents, then the rest. */
  rows: z.array(NeedRowSchema),
  dismissed: z.array(NeedDismissalSchema),
  stale: z.array(z.string()),
  /** Whether a source the rows come from hasn't answered yet, so no rows isn't yet all clear. */
  loading: z.boolean(),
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
