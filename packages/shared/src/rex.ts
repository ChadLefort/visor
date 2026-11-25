import * as z from 'zod/mini';

import { AgentIdSchema, AgentPlaceSchema } from './terminals';

const rexId = (kind: string) =>
  z.string().check(z.regex(new RegExp(`^${kind}:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)));

/** A Rex session's id, like `session:01a1ec0c-a017-79a4-8ae3-acc10c647e6a`. */
export const RexSessionIdSchema = rexId('session');

/** A Rex block's id, like `block:01a1fa04-c956-7f23-b7e7-0c10b13e4b0c`. */
export const RexBlockIdSchema = rexId('block');

const fraction = z.number().check(z.gte(0), z.lte(1));

/**
 * What the program in a pane reports, most pressing first: waiting on the owner, working, failed,
 * finished its turn, or nothing to say. A pane shows the first of these any of its program's records
 * has, so an agent idle at its own prompt with a background task running still reads as working.
 */
export const REX_STATUSES = ['blocked', 'working', 'error', 'done', 'idle'] as const;

export const RexStatusSchema = z.enum(REX_STATUSES);

export type RexStatus = z.infer<typeof RexStatusSchema>;

/** A terminal in a window, and where it sits as [x, y, width, height] fractions of the window. */
const RexPaneSchema = z.object({
  id: RexBlockIdSchema,
  label: z.string(),
  /** The program in front, like `claude` or `zsh`, or empty when Rex doesn't say. */
  program: z.string(),
  status: RexStatusSchema,
  rect: z.tuple([fraction, fraction, fraction, fraction]),
  /** Over the layout in a floating layer, like a popup. */
  floating: z.boolean(),
});

/** A window, which Rex shows as a tab, with its panes in layout order. */
const RexWindowSchema = z.object({
  id: z.string(),
  label: z.string(),
  focused: z.nullable(RexBlockIdSchema),
  /** A pane zoomed to fill the window. */
  zoomed: z.nullable(RexBlockIdSchema),
  panes: z.array(RexPaneSchema),
});

/**
 * The Rex sessions on Visor's own machine with their windows and panes, and the owner's keys for
 * each action, like `["ctrl+b", "shift+5"]` for split right, with the popups their config binds.
 */
export const RexSessionsSchema = z.object({
  /** Whether a Rex server answered at all. */
  available: z.boolean(),
  sessions: z.array(
    z.object({
      id: RexSessionIdSchema,
      label: z.string(),
      active: z.nullable(z.string()),
      windows: z.array(RexWindowSchema),
    }),
  ),
  keys: z.record(z.string(), z.array(z.string())),
  popups: z.array(z.string()),
});

export type RexSessions = z.infer<typeof RexSessionsSchema>;

const block = z.optional(RexBlockIdSchema);

/** A window's id as Rex gives it, like `window:01a1fa04-c956-7f23-b7e7-0c10b13e4b0c`. */
const window = z.string().check(z.regex(/^window:[0-9a-f-]{1,36}$/));

/** A name for a session or a window; an empty one gives back the name Rex chose. */
const label = z.string().check(z.maxLength(128));

/**
 * What the phone can ask Rex to do on a session, as the owner's key bindings do on the Mac. A pane's
 * actions act on `block`, the pane the phone shows.
 */
export const RexActionSchema = z.discriminatedUnion('action', [
  z.object({
    action: z.enum([
      'split-right',
      'split-down',
      'close',
      'zoom',
      'balance',
      'next-pane',
      'previous-pane',
      'new-tab',
      'new-session',
    ]),
    block,
  }),
  z.object({ action: z.enum(['next-tab', 'previous-tab']) }),
  /** The tab to go to, from 1. */
  z.object({ action: z.literal('go-to-tab'), index: z.int().check(z.gte(1), z.lte(99)) }),
  /** The popup to open or close, by its name in the owner's config. */
  z.object({ action: z.literal('popup'), block, name: z.string().check(z.regex(/^[\w-]{1,40}$/)) }),
  /** The session goes, with every window in it. */
  z.object({ action: z.literal('close-session') }),
  z.object({ action: z.literal('rename-session'), label }),
  /** A window goes, with every pane in it. */
  z.object({ action: z.literal('close-window'), window }),
  z.object({ action: z.literal('rename-window'), window, label }),
  /** A pane moves into a split beside `target`, on the side of it the pane was dropped on. */
  z.object({
    action: z.literal('move-pane'),
    block: RexBlockIdSchema,
    target: RexBlockIdSchema,
    side: z.enum(['left', 'right', 'top', 'bottom']),
  }),
  /** A pane leaves its tab's split for a tab of its own. */
  z.object({ action: z.literal('break-out'), block: RexBlockIdSchema }),
  /** The agent a new tab runs, and where it starts; `here` is where the pane is working. */
  z.object({
    action: z.literal('new-agent'),
    block,
    agent: AgentIdSchema,
    place: AgentPlaceSchema,
  }),
]);

export type RexAction = z.infer<typeof RexActionSchema>;

/** A new session, with the agent its first shell starts when one is asked for. */
export const RexNewSessionSchema = z.object({
  agent: z.optional(z.object({ agent: AgentIdSchema, place: AgentPlaceSchema })),
});

export type RexNewSession = z.infer<typeof RexNewSessionSchema>;

export type RexActionName = RexAction['action'];

/** The pane to show once the action ran, or none when nothing is left to show. */
export const RexActionResultSchema = z.object({
  focus: z.nullable(z.object({ session: RexSessionIdSchema, block: RexBlockIdSchema })),
});

export type RexActionResult = z.infer<typeof RexActionResultSchema>;

/**
 * What a Rex terminal's stream sends: the terminal's snapshot once, then the program's bytes, both
 * base64, its size as it changes, and its program's exit. The list's own stream sends `status` when
 * a pane's changes.
 */
export const REX_EVENTS = {
  snapshot: 'snapshot',
  data: 'data',
  resize: 'resize',
  exit: 'exit',
  status: 'status',
} as const;

/** What a `status` event says: the pane, and what its program reports now. */
export const RexStatusEventSchema = z.object({ block: RexBlockIdSchema, status: RexStatusSchema });

export type RexStatusEvent = z.infer<typeof RexStatusEventSchema>;
