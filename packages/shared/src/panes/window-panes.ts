import * as z from 'zod/mini';

import { PLACES } from '../navigation/views';
import { WebUrlSchema } from '../wire';

export const PANE_LIMITS = {
  panes: 9,
  phonePanes: 2,
  foldablePanes: 4,
  workspaces: 9,
  minWidth: 320,
  minHeight: 200,
  floating: 6,
  floatingMinWidth: 360,
  floatingMinHeight: 240,
  workspaceName: 24,
  agentShells: 4,
} as const;

export const PANES_COMMAND_MS = 10_000;
export const PANE_HOST_LIMIT = 8;
export const PANES_RESULT_BYTES = 32 * 1024;
export const PANE_TEXT_LENGTH = 200;

export const PANE_HOST_COMMAND = 'command';

export const PANE_HOST_ROUTES = {
  events: '/window-panes/host/events',
  active: '/window-panes/host/active',
  result: '/window-panes/host/result',
} as const;

const PaneIdSchema = z.string().check(z.regex(/^[0-9a-f]{8}$/));

export const PANES_ACTIONS = [
  'list',
  'open',
  'split',
  'focus',
  'close',
  'float',
  'maximize',
  'dock',
] as const;

export const PANE_CONTENTS = [
  'chat',
  'place',
  'conversation',
  'terminal',
  'page',
  'file',
  'link',
] as const;

export const PANE_KINDS = ['empty', ...PANE_CONTENTS, 'rex'] as const;

const KEY = String.raw`[\w.-]{1,200}`;
const REPOSITORY = String.raw`[\w.-]{1,100}/[\w.-]{1,100}`;

const PANE_LINKS = [
  new RegExp(`^/chat/${KEY}$`),
  new RegExp(`^/github/${REPOSITORY}/pull/\\d{1,9}$`),
  new RegExp(`^/github/${REPOSITORY}/runs/\\d{1,15}$`),
  /^\/jira\/[A-Z][A-Z0-9]{0,9}-\d{1,9}$/,
  new RegExp(`^/servers/${KEY}$`),
] as const;

const PaneLinkSchema = z
  .string()
  .check(z.refine((path) => PANE_LINKS.some((link) => link.test(path))));

const PanePlaceSchema = z.enum(PLACES.map(({ id }) => id).filter((id) => id !== 'terminal'));

const folder = z.string().check(z.minLength(1), z.maxLength(4096));

export const PanesParametersSchema = z.strictObject({
  action: z.enum(PANES_ACTIONS),
  content: z.optional(z.enum(PANE_CONTENTS)),
  place: z.optional(PanePlaceSchema),
  conversation: z.optional(z.string().check(z.regex(new RegExp(`^${KEY}$`)))),
  url: z.optional(WebUrlSchema.check(z.maxLength(8192))),
  directory: z.optional(folder),
  file: z.optional(folder),
  path: z.optional(PaneLinkSchema),
  direction: z.optional(z.enum(['right', 'down', 'replace'])),
  pane: z.optional(PaneIdSchema),
  workspace: z.optional(z.string().check(z.minLength(1), z.maxLength(PANE_LIMITS.workspaceName))),
  focus: z.optional(z.boolean()),
});

export type PanesParameters = z.infer<typeof PanesParametersSchema>;

export type PanesAction = PanesParameters['action'];

export type PanesCommand = {
  id: string;
  expiresAt: number;
  command: PanesParameters;
};

const text = z.string().check(z.maxLength(PANE_TEXT_LENGTH));
const share = z.number().check(z.minimum(0), z.maximum(1));

const PaneSchema = z.strictObject({
  id: PaneIdSchema,
  number: z.number().check(z.int(), z.minimum(1)),
  kind: z.enum(PANE_KINDS),
  title: text,
  detail: z.optional(text),
  frame: z.strictObject({ x: share, y: share, width: share, height: share }),
  focused: z.boolean(),
  maximized: z.boolean(),
  floating: z.boolean(),
});

const WorkspaceSchema = z.strictObject({ id: PaneIdSchema, name: text });

const PanesLayoutSchema = z.strictObject({
  window: z.strictObject({ name: text }),
  workspace: WorkspaceSchema,
  workspaces: z.array(
    z.extend(WorkspaceSchema, { panes: z.number().check(z.int(), z.minimum(1)) }),
  ),
  panes: z.array(PaneSchema),
  changed: z.optional(PaneIdSchema),
});

export type PanesLayout = z.infer<typeof PanesLayoutSchema>;

const PanesRefusalSchema = z.strictObject({
  error: z.string().check(z.minLength(1), z.maxLength(300)),
});

const PanesOutputSchema = z.union([PanesLayoutSchema, PanesRefusalSchema]);

export type PanesOutput = z.infer<typeof PanesOutputSchema>;

export const PanesResultSchema = z.strictObject({
  id: z.uuid(),
  host: z.uuid(),
  output: PanesOutputSchema,
});

export const PaneHostSchema = z.strictObject({ host: z.uuid() });
