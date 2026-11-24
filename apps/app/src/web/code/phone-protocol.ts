import {
  COMMENT_LINES,
  EXPLAIN_THIS,
  FIND_FILES,
  FIX_THIS,
  GO_TO_DEFINITION,
  SAVE_FILE,
  SEARCH_CODE,
} from '@visor/editor/tab-commands';
import { CodeCommentSchema } from '@visor/shared/code/comments';
import type { GIT_SIDES } from '@visor/shared/git';
import { DiffScopeSchema, ResolvedCommentSchema } from '@visor/shared/types';
import * as z from 'zod/mini';

/**
 * What the page and the iPhone app say to each other while the app hosts the Code view or a diff: the messages
 * the page posts to its `visorEditor` handler, the methods the app calls on `window.visorPhone` and
 * the commands it runs. VisorKit decodes `phone-protocol.fixtures.json` to stay in step.
 */
const ConversationSchema = z.object({ key: z.string(), summary: z.string() });

const ReplySchema = z.object({
  id: z.string(),
  by: z.enum(['agent', 'owner']),
  text: z.string(),
  at: z.string(),
});

/** A comment thread on the open file or the diff, with what the app shows of it worked out already. */
const PhoneThreadSchema = z.object({
  id: z.string(),
  by: z.enum(['agent', 'owner']),
  path: z.string(),
  first: z.int(),
  last: z.int(),
  whole: z.optional(z.literal(true)),
  /** Where it is, as the web names it: `src/app.ts`, `src/app.ts:4`, `src/app.ts:4-6` or `src/app.ts:4 (old)`. */
  label: z.string(),
  text: z.string(),
  /** The lines it's about, as they read when it was written. The agent's don't carry them. */
  quote: z.string(),
  at: z.optional(z.string()),
  conversation: z.optional(ConversationSchema),
  resolved: z.optional(ResolvedCommentSchema),
  replies: z.array(ReplySchema),
  /** Whether the owner can answer in it. */
  replyable: z.boolean(),
});

export type PhoneThread = z.infer<typeof PhoneThreadSchema>;

/** Lines in a diff are on its old side in this comparison, or its new side when this is left out. */
const DiffSideFields = {
  oldSide: z.optional(DiffScopeSchema),
  scope: z.optional(DiffScopeSchema),
};

// Spelled out, so the page's first load doesn't bring every Git schema with it.
const GitSideSchema = z.enum(['staged', 'unstaged'] as const satisfies typeof GIT_SIDES);

/** A file the diff changed, for the app's tree of them. */
const ChangedFileSchema = z.object({
  path: z.string(),
  /** Where a renamed file was. */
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
  /** The threads on the open file or the diff. */
  z.object({
    type: z.literal('comments'),
    folder: z.string(),
    /** The open file, in the editor. */
    path: z.optional(z.string()),
    threads: z.array(PhoneThreadSchema),
  }),
  /** Lines to write a comment on, and the folder's conversations to send it to. */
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
  /** A marker was tapped: the threads that start on its line. */
  z.object({ type: z.literal('open'), ids: z.array(z.string()) }),
  z.object({
    type: z.literal('tabs'),
    folder: z.string(),
    tabs: z.array(PhoneTabSchema),
    active: z.optional(z.string()),
  }),
  /** The diff's comparison and the files it changed, with the one picked last. */
  z.object({
    type: z.literal('changes'),
    scope: DiffScopeSchema,
    /** The comparisons to pick from, in order, as the web names them. */
    scopes: z.array(z.object({ id: DiffScopeSchema, label: z.string() })),
    files: z.array(ChangedFileSchema),
    /** Why the server can't make the comparison, as it says. */
    unavailable: z.optional(z.string()),
    active: z.optional(z.string()),
  }),
  /** A commit's id and the files it changed, with the one picked last. */
  z.object({
    type: z.literal('commit'),
    id: z.string(),
    files: z.array(ChangedFileSchema),
    active: z.optional(z.string()),
  }),
  /**
   * The changed file `/git/file` shows, for a Code folder's `folder=` or a conversation's `key=`:
   * which side of the index it's on and how many hunks it has.
   */
  z.object({
    type: z.literal('gitFile'),
    path: z.string(),
    side: GitSideSchema,
    hunks: z.int(),
  }),
  /** How many comments the diff's review holds, so the app's Send review button can wait for one. */
  z.object({ type: z.literal('review'), drafts: z.int() }),
  /** The page's errors, which the app's debug builds post for tours to read. */
  z.object({ type: z.literal('log'), text: z.string() }),
]);

export type PhoneMessage = z.infer<typeof PhoneMessageSchema>;

const FolderSchema = z.string();
const TabInputSchema = z.object({ path: z.string().check(z.minLength(1)) });

/** What each method the app calls takes, checked as it comes in. */
export const PhoneInputs = {
  /** The message a comment or a reply goes as, for the app to send. */
  message: z.object({
    path: z.string().check(z.minLength(1)),
    first: z.int(),
    last: z.int(),
    text: z.string(),
    note: z.string().check(z.trim(), z.minLength(1)),
    whole: z.optional(z.literal(true)),
    replyTo: z.optional(z.object({ id: z.string(), text: z.string() })),
    ...DiffSideFields,
  }),
  sent: z.object({ folder: FolderSchema, comment: CodeCommentSchema, to: ConversationSchema }),
  dismiss: z.object({ folder: FolderSchema, id: z.string() }),
  refresh: z.unknown(),
  /** A thread's lines: the editor goes to the line, a diff finds the thread by its id. */
  reveal: z.object({ line: z.int().check(z.gt(0)), id: z.optional(z.string()) }),
  openTab: TabInputSchema,
  closeTab: TabInputSchema,
  closeOtherTabs: TabInputSchema,
  /** Shows one of the diff's files. */
  showFile: TabInputSchema,
  /** Compares the diff another way. */
  scope: DiffScopeSchema,
  /** Shows a changed file's staged or unstaged diff. */
  side: GitSideSchema,
  /** Sends the diff's comments and note as a review, as its own Send review button does. */
  sendReview: z.unknown(),
  run: z.string(),
};

export type PhoneMethod = keyof typeof PhoneInputs;

export type PhoneMethods = Record<PhoneMethod, (input: unknown) => unknown>;

/** What only a diff serves; a commit's serves `showFile` too. */
export type DiffMethod = 'showFile' | 'scope' | 'sendReview';

/** What only a changed file's diff serves. */
export type GitFileMethod = 'side';

/** What only the editor serves. */
export type EditorMethod = 'openTab' | 'closeTab' | 'closeOtherTabs';

/** The page's commands the app offers in its bar and edit menu. */
export const PHONE_COMMANDS = [
  COMMENT_LINES,
  EXPLAIN_THIS,
  FIX_THIS,
  GO_TO_DEFINITION,
  FIND_FILES,
  SEARCH_CODE,
  SAVE_FILE,
];
