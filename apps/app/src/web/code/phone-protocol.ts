import { ResolvedCommentSchema } from '@visor/shared/chats/ticket';
import { CodeCommentSchema } from '@visor/shared/code/comments';
import { DiffScopeSchema } from '@visor/shared/git/diff-scopes';
import type { GIT_SIDES } from '@visor/shared/git/git';
import * as z from 'zod/mini';

// VisorKit decodes `phone-protocol.fixtures.json` to stay in step.
const ConversationSchema = z.object({ key: z.string(), summary: z.string() });

const ReplySchema = z.object({
  id: z.string(),
  by: z.enum(['agent', 'owner']),
  text: z.string(),
  at: z.string(),
});

const PhoneThreadSchema = z.object({
  id: z.string(),
  by: z.enum(['agent', 'owner']),
  path: z.string(),
  first: z.int(),
  last: z.int(),
  whole: z.optional(z.literal(true)),
  label: z.string(),
  text: z.string(),
  quote: z.string(),
  at: z.optional(z.string()),
  conversation: z.optional(ConversationSchema),
  resolved: z.optional(ResolvedCommentSchema),
  replies: z.array(ReplySchema),
  replyable: z.boolean(),
});

export type PhoneThread = z.infer<typeof PhoneThreadSchema>;

const DiffSideFields = {
  oldSide: z.optional(DiffScopeSchema),
  scope: z.optional(DiffScopeSchema),
};

const GitLayoutSchema = z.enum(['unified', 'split']);

export type GitLayout = z.infer<typeof GitLayoutSchema>;

// Spelled out, so the page's first load doesn't bring every Git schema with it.
const GitSideSchema = z.enum(['staged', 'unstaged'] as const satisfies typeof GIT_SIDES);

const ChangedFileSchema = z.object({
  path: z.string(),
  from: z.optional(z.string()),
  change: z.enum(['added', 'deleted', 'renamed', 'modified']),
  added: z.int(),
  removed: z.int(),
});

const PhoneTabSchema = z.object({
  path: z.string(),
  name: z.string(),
  folder: z.optional(z.string()),
});

export const PhoneMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready') }),
  z.object({ type: z.literal('selection'), selected: z.boolean() }),
  z.object({ type: z.literal('dialog'), open: z.boolean() }),
  z.object({
    type: z.literal('comments'),
    folder: z.string(),
    path: z.optional(z.string()),
    threads: z.array(PhoneThreadSchema),
  }),
  z.object({
    type: z.literal('compose'),
    draft: z.object({
      folder: z.string(),
      path: z.string(),
      first: z.int(),
      last: z.int(),
      text: z.string(),
      note: z.string(),
      whole: z.optional(z.literal(true)),
      ...DiffSideFields,
    }),
    label: z.string(),
    conversations: z.array(ConversationSchema),
  }),
  z.object({ type: z.literal('open'), ids: z.array(z.string()) }),
  z.object({
    type: z.literal('snippet'),
    folder: z.string(),
    id: z.string(),
    label: z.string(),
    text: z.string(),
    content: z.string(),
  }),
  z.object({ type: z.literal('reveal'), folder: z.string(), path: z.string() }),
  z.object({
    type: z.literal('tabs'),
    folder: z.string(),
    tabs: z.array(PhoneTabSchema),
    active: z.optional(z.string()),
  }),
  z.object({
    type: z.literal('changes'),
    scope: DiffScopeSchema,
    scopes: z.array(z.object({ id: DiffScopeSchema, label: z.string() })),
    files: z.array(ChangedFileSchema),
    unavailable: z.optional(z.string()),
    active: z.optional(z.string()),
  }),
  z.object({
    type: z.literal('commit'),
    id: z.string(),
    files: z.array(ChangedFileSchema),
    active: z.optional(z.string()),
  }),
  z.object({
    type: z.literal('gitFile'),
    path: z.string(),
    side: GitSideSchema,
    hunks: z.int(),
  }),
  z.object({ type: z.literal('review'), drafts: z.int() }),
  z.object({
    type: z.literal('unavailable'),
    folder: z.string(),
    path: z.string(),
    reason: z.string(),
  }),
  z.object({
    type: z.literal('history'),
    folder: z.string(),
    back: z.boolean(),
    forward: z.boolean(),
  }),
  z.object({ type: z.literal('log'), text: z.string() }),
  // A key the app owns, read by the page because only it knows the editor's Vim mode.
  z.object({ type: z.literal('key'), action: z.string() }),
]);

export type PhoneMessage = z.infer<typeof PhoneMessageSchema>;

const DirectorySchema = z.string();
const TabInputSchema = z.object({ path: z.string().check(z.minLength(1)) });

const CommentInputSchema = z.object({
  path: z.string().check(z.minLength(1)),
  first: z.int(),
  last: z.int(),
  text: z.string(),
  note: z.string().check(z.trim(), z.minLength(1)),
  whole: z.optional(z.literal(true)),
  replyTo: z.optional(z.object({ id: z.string(), text: z.string() })),
  ...DiffSideFields,
});

export const PhoneInputs = {
  message: CommentInputSchema,
  addToReview: CommentInputSchema,
  sent: z.object({ folder: DirectorySchema, comment: CodeCommentSchema, to: ConversationSchema }),
  dismiss: z.object({ folder: DirectorySchema, id: z.string() }),
  refresh: z.unknown(),
  reveal: z.object({ line: z.int().check(z.gt(0)), id: z.optional(z.string()) }),
  openTab: z.object({
    path: z.string().check(z.minLength(1)),
    line: z.optional(z.int().check(z.gt(0))),
  }),
  closeTab: TabInputSchema,
  closeOtherTabs: TabInputSchema,
  readEdits: TabInputSchema,
  takeEdits: z.object({
    path: z.string().check(z.minLength(1)),
    edits: z.object({
      text: z.string(),
      saved: z.string(),
      revision: z.string(),
      anchor: z.int(),
      head: z.int(),
      scrollTop: z.number(),
    }),
  }),
  leaveTab: z.object({ path: z.string().check(z.minLength(1)), text: z.string() }),
  openFolder: z.object({
    folder: DirectorySchema.check(z.minLength(1)),
    file: z.optional(z.string()),
    line: z.optional(z.int().check(z.gt(0))),
  }),
  showFile: TabInputSchema,
  scope: DiffScopeSchema,
  side: GitSideSchema,
  layout: GitLayoutSchema,
  theme: z.string().check(z.minLength(1)),
  sendReview: z.unknown(),
  scroll: z.object({
    motion: z.enum(['down', 'up', 'half-down', 'half-up', 'page-down', 'page-up', 'first', 'last']),
    count: z.int().check(z.gt(0)),
  }),
  scrollsSideways: z.object({
    x: z.number(),
    y: z.number(),
    towards: z.enum(['start', 'end']),
  }),
  run: z.string(),
};

export type PhoneMethod = keyof typeof PhoneInputs;

export type PhoneMethods = Record<PhoneMethod, (input: unknown) => unknown>;

export type DiffMethod = 'showFile' | 'scope' | 'addToReview' | 'sendReview';

export type GitFileMethod = 'side' | 'layout';

export type HostMethod = 'run' | 'scroll' | 'scrollsSideways' | 'theme';

export type EditorMethod =
  'openTab' | 'closeTab' | 'closeOtherTabs' | 'readEdits' | 'takeEdits' | 'leaveTab' | 'openFolder';
