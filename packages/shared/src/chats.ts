import * as z from 'zod/mini';

import { FileMentionsSchema } from './code/file-mentions';
import { PULL_REQUEST_URL } from './github';
import { HandOffInputSchema } from './hand-offs';
import { ImageAttachmentsSchema } from './images/attachments';
import { JIRA_KEY } from './jira-panel';
import { MessageMentionsSchema } from './mentions';
import { MAX_MESSAGE_LENGTH } from './messages';
import { type PlanningSource, PlanningSourceSchema } from './planning';
import { AgentSettingsSchema } from './types';
import { withError } from './wire';

/**
 * A link to set, or null to clear it; a missing field leaves that link alone. A pull request adds to
 * the ones already linked, and `unlinkPullRequest` takes one off.
 */
export const ItemLinksSchema = z.object({
  linkedTicket: z.optional(
    z.nullable(
      z.object({
        key: z.string().check(z.regex(JIRA_KEY)),
        summary: z.optional(z.string().check(z.maxLength(300))),
      }),
    ),
  ),
  pullRequest: z.optional(
    z.nullable(
      z.pipe(
        z.string().check(z.regex(PULL_REQUEST_URL)),
        z.transform((url) => ({ number: Number(PULL_REQUEST_URL.exec(url)?.[3]), url })),
      ),
    ),
  ),
  unlinkPullRequest: z.optional(z.string().check(z.regex(PULL_REQUEST_URL))),
});

export type ItemLinks = z.infer<typeof ItemLinksSchema>;

export const ITEM_LINKS_ERROR =
  'Link a Jira key with an optional summary of up to 300 characters, or a github.com pull request URL.';

export const MAX_CHAT_TITLE = 120;

export const RenameChatSchema = z.object({
  title: z.string().check(z.trim(), z.minLength(1), z.maxLength(MAX_CHAT_TITLE)),
});

export const RENAME_CHAT_ERROR = `Name the chat in up to ${MAX_CHAT_TITLE} characters.`;

const ContentSchema = z.string().check(z.maxLength(MAX_MESSAGE_LENGTH));

// A message needs text, or at least an image or a file.
export const saysSomething = (input: {
  content: string;
  images?: unknown[];
  fileMentions?: unknown[];
}) =>
  Boolean(input.content.trim()) ||
  Boolean(input.images?.length) ||
  Boolean(input.fileMentions?.length);

/** A new chat's first message, where it works, and what it's linked to. */
export const NewChatSchema = z
  .object({
    content: ContentSchema,
    images: z.optional(ImageAttachmentsSchema),
    fileMentions: z.optional(FileMentionsSchema),
    folder: z.optional(z.string()),
    mode: z.enum(['folder', 'worktree']),
    /** One of the project's worktrees, already made, which the chat works in rather than a new one. */
    worktree: z.optional(z.string().check(z.maxLength(4096))),
    agent: z.optional(
      withError(AgentSettingsSchema, 'Provide provider, modelId, and a supported thinkingLevel.'),
    ),
    links: z.optional(withError(ItemLinksSchema, ITEM_LINKS_ERROR)),
    /** The linked instances the first message mentions, which Visor hands it to as the chat starts. */
    handOff: z.optional(HandOffInputSchema),
    /** Models the first message names in passing, which the agent reads about. */
    mentions: z.optional(MessageMentionsSchema),
    planningSource: z.optional(PlanningSourceSchema),
    /**
     * Background Visor reads with the first message and the page doesn't show, like the conversation
     * a side chat was opened from.
     */
    context: z.optional(ContentSchema),
  })
  .check(
    z.refine(saysSomething),
    z.refine(({ mode, folder }) => mode !== 'worktree' || Boolean(folder)),
    z.refine(({ mode, worktree }) => worktree === undefined || mode === 'worktree'),
  );

export type NewChatInput = z.infer<typeof NewChatSchema>;

type StartedChat = {
  key: string;
  summary: string;
  instance?: { name: string; url: string };
  /** It carried on a chat the conversation started there before. */
  continued?: true;
};

/** What `start_chat` answers, which the transcript turns into a card that opens the chat. */
export const startedChatText = ({ key, summary, instance, continued }: StartedChat) =>
  instance
    ? `${continued ? 'Continued' : 'Started'} the chat "${summary}" (${key}) on ${instance.name}: ${instance.url}/chat/${key}. Its answer comes back here as a report when it finishes.`
    : `Started the chat "${summary}" (${key}). It works on its own; the owner sees it under Chats.`;

const STARTED =
  /^(Started|Continued) the chat "(.*)" \(([\w-]+)\)(?: on (.+): (https?:\/\/[^/\s]+)\/chat\/[\w-]+)?\. /;

/** The chat a `start_chat` answer names, and the linked instance it's on, if it's on another. */
export const startedChat = (text: string): StartedChat | undefined => {
  const [, verb, summary, key, name, url] = STARTED.exec(text) ?? [];

  if (summary === undefined || !key) return undefined;

  if (!name || !url) return verb === 'Started' ? { key, summary } : undefined;

  return {
    key,
    summary,
    instance: { name, url },
    ...(verb === 'Continued' ? { continued: true } : {}),
  };
};

export type ChatLink =
  | {
      kind: 'jira' | 'pull';
      label: string;
      links: { linkedTicket?: { key: string }; pullRequest?: string };
      planningSource?: never;
    }
  | { kind: 'todo' | 'event'; label: string; links?: never; planningSource: PlanningSource };

export const parseChatLink = (link?: string): ChatLink | undefined => {
  if (!link) return undefined;

  if (JIRA_KEY.test(link))
    return { kind: 'jira', label: link, links: { linkedTicket: { key: link } } };

  const pull = PULL_REQUEST_URL.exec(link);

  if (pull)
    return {
      kind: 'pull',
      label: `${pull[1]}/${pull[2]}#${pull[3]}`,
      links: { pullRequest: link },
    };

  const source = PlanningSourceSchema.safeParse({
    kind: link.startsWith('todo-') ? 'todo' : 'event',
    id: link,
  });

  return source.success
    ? { kind: source.data.kind, label: link, planningSource: source.data }
    : undefined;
};

/** The owner's Remove: with `runs`, a split's runs go with the conversation that started them. */
export const RemoveConversationSchema = z.strictObject({
  runs: z.optional(z.boolean()),
  /** The runs the owner was shown, by key: Remove refuses when they've changed since. */
  seen: z.optional(z.array(z.string().check(z.maxLength(300))).check(z.maxLength(200))),
});

export type RemoveConversation = z.infer<typeof RemoveConversationSchema>;

/**
 * The runs Remove would take with a conversation that split: every run of its split, a move's new
 * run included, bar a run here that's archived, which stays in the archive.
 */
export const RemovableRunsSchema = z.object({
  runs: z.array(
    z.object({
      key: z.string(),
      title: z.string(),
      /** Still working or waiting on the owner, so removing it stops that. */
      live: z.boolean(),
      /** The other instance it's on, by name. */
      instance: z.optional(z.string()),
    }),
  ),
});

export type RemovableRuns = z.infer<typeof RemovableRunsSchema>;

/** What Remove answers: the runs that stayed where they are, each in a sentence. */
export const RemovedSchema = z.object({ ok: z.literal(true), stayed: z.array(z.string()) });
