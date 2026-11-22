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
import { ResolvedCommentSchema } from '@visor/shared/types';
import * as z from 'zod/mini';

/**
 * What the page and the iPhone app say to each other while the app hosts the Code view: the messages
 * the page posts to its `visorEditor` handler, the methods the app calls on `window.visorPhone` and
 * the commands it runs. VisorKit decodes `phone-protocol.fixtures.json` to stay in step.
 */
const ConversationSchema = z.object({ key: z.string(), summary: z.string() });

const SentCodeCommentSchema = z.extend(CodeCommentSchema, {
  sentTo: z.string(),
  sentKey: z.optional(z.string()),
  sentAt: z.optional(z.string()),
});

const ReplySchema = z.object({
  id: z.string(),
  by: z.enum(['agent', 'owner']),
  text: z.string(),
  at: z.string(),
});

/** A comment thread on the open file, with what the app shows of it worked out already. */
const PhoneThreadSchema = z.object({
  id: z.string(),
  by: z.enum(['agent', 'owner']),
  path: z.string(),
  first: z.int(),
  last: z.int(),
  whole: z.optional(z.literal(true)),
  /** Where it is, as the web names it: `src/app.ts`, `src/app.ts:4` or `src/app.ts:4-6`. */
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

const PhoneTabSchema = z.object({
  path: z.string(),
  name: z.string(),
  folder: z.optional(z.string()),
});

export const PhoneMessageSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('ready') }),
  z.object({ type: z.literal('selection'), selected: z.boolean() }),
  /** The threads on the open file, and every sent comment in its folder for the app to keep. */
  z.object({
    type: z.literal('comments'),
    folder: z.string(),
    path: z.string(),
    threads: z.array(PhoneThreadSchema),
    kept: z.array(SentCodeCommentSchema),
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
  }),
  sent: z.object({ folder: FolderSchema, comment: CodeCommentSchema, to: ConversationSchema }),
  dismiss: z.object({ folder: FolderSchema, id: z.string() }),
  /** The sent comments the app kept from before, back in a page whose storage went with its screen. */
  seed: z.object({ folder: FolderSchema, sent: z.array(SentCodeCommentSchema) }),
  refresh: z.unknown(),
  reveal: z.object({ line: z.int().check(z.gt(0)) }),
  openTab: TabInputSchema,
  closeTab: TabInputSchema,
  closeOtherTabs: TabInputSchema,
  run: z.string(),
};

export type PhoneMethod = keyof typeof PhoneInputs;

export type PhoneMethods = Record<PhoneMethod, (input: unknown) => unknown>;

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
