// Needs you as the server lists it, for the web app and simple clients like the iPhone app alike.
import * as z from 'zod/mini';

import { LinkMemberSchema } from './link';
import { NeedsYouItemSchema } from './needs-you';
import { NeedDismissalInputSchema, NeedDismissalSchema } from './needs-you-dismissals';
import { RemoteItemSchema } from './priority';
import { TicketSchema } from './types';

/** What `GET /api/needs` takes: the client's IANA zone; anything else means the server's. */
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
  'other',
] as const;

export const NeedActionSchema = z.object({
  /** `approve`, `reply:<n>`, `snooze`, `done` or `dismiss`. */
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
  /** The linked instance it waits on. */
  instance: z.optional(LinkMemberSchema),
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
});

export type Needs = z.infer<typeof NeedsSchema>;
