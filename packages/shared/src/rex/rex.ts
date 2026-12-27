import * as z from 'zod/mini';

import { AgentIdSchema, AgentPlaceSchema, ChatHarnessSchema } from '../terminal/terminals';
import { RexPromptIdSchema } from './rex-prompt';

const rexId = (kind: string) =>
  z.string().check(z.regex(new RegExp(`^${kind}:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)));

export const RexSessionIdSchema = rexId('session');

export const REX_SHELL_FLAVOR = 'com.superlogical.terminal.shell';

export const REX_SHELL_PROGRAMS = [
  'sh',
  'bash',
  'zsh',
  'fish',
  'dash',
  'ash',
  'csh',
  'tcsh',
  'ksh',
  'nu',
  'elvish',
  'pwsh',
] as const;

export const RexBlockIdSchema = rexId('block');

const fraction = z.number().check(z.gte(0), z.lte(1));

export const REX_STATUSES = ['blocked', 'working', 'error', 'done', 'idle'] as const;

export const RexStatusSchema = z.enum(REX_STATUSES);

export type RexStatus = z.infer<typeof RexStatusSchema>;

const RexPaneSchema = z.object({
  id: RexBlockIdSchema,
  /** The pane as presence and notifications name it, from `rexPaneKey`. */
  paneKey: z.string(),
  label: z.string(),
  program: z.string(),
  folder: z.optional(z.string()),
  chatHarness: z.optional(z.nullable(ChatHarnessSchema)),
  status: RexStatusSchema,
  rect: z.tuple([fraction, fraction, fraction, fraction]),
  floating: z.boolean(),
});

export type RexPane = z.infer<typeof RexPaneSchema>;

export type RexLayout =
  | { pane: string }
  | {
      split: {
        direction: 'horizontal' | 'vertical';
        ratio: number;
        before: RexLayout;
        after: RexLayout;
      };
    };

const RexLayoutSchema: z.ZodMiniType<RexLayout> = z.union([
  z.object({ pane: RexBlockIdSchema }),
  z.object({
    split: z.object({
      direction: z.enum(['horizontal', 'vertical']),
      ratio: fraction,
      get before() {
        return RexLayoutSchema;
      },
      get after() {
        return RexLayoutSchema;
      },
    }),
  }),
]);

const RexWindowSchema = z.object({
  id: z.string(),
  label: z.string(),
  focused: z.nullable(RexBlockIdSchema),
  zoomed: z.nullable(RexBlockIdSchema),
  layout: z.nullable(RexLayoutSchema),
  panes: z.array(RexPaneSchema),
});

export type RexWindow = z.infer<typeof RexWindowSchema>;

const RexSessionSchema = z.object({
  id: RexSessionIdSchema,
  label: z.string(),
  active: z.nullable(z.string()),
  windows: z.array(RexWindowSchema),
});

export type RexSession = z.infer<typeof RexSessionSchema>;

export const RexSessionsSchema = z.object({
  available: z.boolean(),
  sessions: z.array(RexSessionSchema),
  keys: z.record(z.string(), z.array(z.string())),
  popups: z.array(z.string()),
});

export type RexSessions = z.infer<typeof RexSessionsSchema>;

const block = z.optional(RexBlockIdSchema);
const window = z.string().check(z.regex(/^window:[0-9a-f-]{1,36}$/));
const label = z.string().check(z.maxLength(128));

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
  z.object({ action: z.literal('go-to-tab'), index: z.int().check(z.gte(1), z.lte(99)) }),
  z.object({ action: z.literal('popup'), block, name: z.string().check(z.regex(/^[\w-]{1,40}$/)) }),
  z.object({ action: z.literal('close-session') }),
  z.object({ action: z.literal('rename-session'), label }),
  z.object({ action: z.literal('close-window'), window }),
  z.object({ action: z.literal('rename-window'), window, label }),
  z.object({ action: z.literal('rename-block'), block: RexBlockIdSchema, label }),
  z.object({
    action: z.literal('move-pane'),
    block: RexBlockIdSchema,
    target: RexBlockIdSchema,
    side: z.enum(['left', 'right', 'top', 'bottom']),
  }),
  z.object({ action: z.literal('break-out'), block: RexBlockIdSchema }),
  z.object({ action: z.literal('move-session'), before: z.optional(RexSessionIdSchema) }),
  z.object({ action: z.literal('move-window'), window, before: z.optional(window) }),
  z.object({
    action: z.literal('new-agent'),
    block,
    agent: AgentIdSchema,
    place: AgentPlaceSchema,
  }),
]);

export type RexAction = z.infer<typeof RexActionSchema>;

export const RexNewSessionSchema = z.object({
  agent: z.optional(z.object({ agent: AgentIdSchema, place: AgentPlaceSchema })),
});

export type RexNewSession = z.infer<typeof RexNewSessionSchema>;

export type RexActionName = RexAction['action'];

export const RexActionResultSchema = z.object({
  focus: z.nullable(z.object({ session: RexSessionIdSchema, block: RexBlockIdSchema })),
});

export type RexActionResult = z.infer<typeof RexActionResultSchema>;

export const REX_EVENTS = {
  snapshot: 'snapshot',
  data: 'data',
  resize: 'resize',
  exit: 'exit',
  status: 'status',
  sessions: 'sessions',
} as const;

export const RexStreamQuerySchema = z.object({ snapshot: z.optional(z.literal('gzip')) });

export type RexStreamQuery = z.infer<typeof RexStreamQuerySchema>;

export const RexSizeEventSchema = z.object({ cols: z.int(), rows: z.int() });

export const RexStatusEventSchema = z.object({ block: z.string(), status: RexStatusSchema });

export type RexStatusEvent = z.infer<typeof RexStatusEventSchema>;

export type RexSessionsEvent = { session: string };

export const RexScreenSchema = z.object({ columns: z.int(), rows: z.int(), vt: z.string() });

export type RexScreen = z.infer<typeof RexScreenSchema>;

export const RexRespondSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('allow'), promptId: RexPromptIdSchema }),
  z.strictObject({ kind: z.literal('deny'), promptId: RexPromptIdSchema }),
  z.strictObject({
    kind: z.literal('option'),
    index: z.int().check(z.gte(0), z.lte(9)),
    promptId: RexPromptIdSchema,
  }),
  z.strictObject({
    kind: z.literal('reply'),
    text: z.string().check(z.trim(), z.minLength(1), z.maxLength(4000)),
    promptId: RexPromptIdSchema,
  }),
]);

export type RexRespond = z.infer<typeof RexRespondSchema>;

export const RexRespondResultSchema = z.strictObject({
  ok: z.boolean(),
  stale: z.optional(z.boolean()),
});

export type RexRespondResult = z.infer<typeof RexRespondResultSchema>;

export const rexNoticePath = (session: string, block: string) =>
  `/rex/${encodeURIComponent(session)}/${encodeURIComponent(block)}`;

export const isRexNoticePath = (path: string) => path.startsWith('/rex/');

export const rexPaneKey = (session: string, block: string) => `rex:${session}:${block}`;

const PANE_KEY = /^rex:(session:[^:]+):(block:[^:]+)$/;

export const rexPaneOf = (key: string) => {
  const [, session, block] = PANE_KEY.exec(key) ?? [];

  return session && block ? { session, block } : undefined;
};
