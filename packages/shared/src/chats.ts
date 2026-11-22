import * as z from 'zod/mini';

import { FileMentionsSchema } from './code/file-mentions';
import { PULL_REQUEST_URL } from './github';
import { HandOffInputSchema } from './hand-offs';
import { ImageAttachmentsSchema } from './images/attachments';
import { JIRA_KEY } from './jira-panel';
import { MessageMentionsSchema } from './mentions';
import { MAX_MESSAGE_LENGTH } from './messages';
import { type PlanningSource, PlanningSourceSchema } from './planning';
import { isTaskKey } from './tasks/local-tasks';
import { AgentSettingsSchema } from './types';
import { withError } from './wire';

/** The most tickets or pull requests one request links, and the most tickets a chat holds. */
export const MAX_CHAT_LINKS = 20;

/** The longest summary a linked ticket keeps. */
export const MAX_TICKET_SUMMARY = 300;

const TicketLinkSchema = z.object({
  key: z.string().check(z.regex(JIRA_KEY)),
  summary: z.optional(z.string().check(z.maxLength(MAX_TICKET_SUMMARY))),
});

const PullLinkSchema = z.pipe(
  z.string().check(z.regex(PULL_REQUEST_URL)),
  z.transform((url) => ({ number: Number(PULL_REQUEST_URL.exec(url)?.[3]), url })),
);

/**
 * Links to change; a missing field leaves that link alone. `linkedTicket` sets the chat's primary
 * ticket, the one its branch and checks follow, or with null takes it off and the next one linked
 * takes its place. `linkedTickets` adds tickets beside it and `unlinkTicket` takes one off. A pull
 * request, alone or in `pullRequests`, adds to the ones already linked, and `unlinkPullRequest`
 * takes one off. Older instances read only the single fields.
 */
export const ItemLinksSchema = z.object({
  linkedTicket: z.optional(z.nullable(TicketLinkSchema)),
  linkedTickets: z.optional(z.array(TicketLinkSchema).check(z.maxLength(MAX_CHAT_LINKS))),
  unlinkTicket: z.optional(z.string().check(z.regex(JIRA_KEY))),
  pullRequest: z.optional(z.nullable(PullLinkSchema)),
  pullRequests: z.optional(z.array(PullLinkSchema).check(z.maxLength(MAX_CHAT_LINKS))),
  unlinkPullRequest: z.optional(z.string().check(z.regex(PULL_REQUEST_URL))),
});

export type ItemLinks = z.infer<typeof ItemLinksSchema>;

type LinkedTicket = { key: string; summary?: string };

type TicketLinks = { linkedTicket?: LinkedTicket; linkedTickets?: LinkedTicket[] };

/** Every Jira ticket a chat links, its primary first and each once. */
export const chatTickets = ({ linkedTicket, linkedTickets }: TicketLinks): LinkedTicket[] => {
  const all = [...(linkedTicket ? [linkedTicket] : []), ...(linkedTickets ?? [])];

  return all.filter((ticket, index) => all.findIndex(({ key }) => key === ticket.key) === index);
};

// The tickets as fields again: the first is the primary, and the rest are left out when empty.
const ticketFields = ([primary, ...others]: LinkedTicket[]): TicketLinks => ({
  ...(primary ? { linkedTicket: primary } : {}),
  ...(others.length ? { linkedTickets: others } : {}),
});

/**
 * Links a ticket beside the ones linked already. The first becomes the primary; one linked again
 * keeps its place and takes a new summary. Past the most a chat holds, it's left out.
 */
export const withTicket = (item: TicketLinks, ticket: LinkedTicket): TicketLinks => {
  const tickets = chatTickets(item);
  const known = tickets.some(({ key }) => key === ticket.key);

  if (!known && tickets.length >= MAX_CHAT_LINKS) return ticketFields(tickets);

  return ticketFields(
    known
      ? tickets.map((linked) =>
          linked.key === ticket.key && ticket.summary ? { ...linked, ...ticket } : linked,
        )
      : [...tickets, ticket],
  );
};

/** Takes a ticket off; taking off the primary makes the next one linked the primary. */
export const withoutTicket = (item: TicketLinks, key: string): TicketLinks =>
  ticketFields(chatTickets(item).filter((ticket) => ticket.key !== key));

/**
 * A primary ticket set the way older instances set their only one: it replaces the primary, and
 * null takes the primary off.
 */
export const withPrimaryTicket = (item: TicketLinks, ticket: LinkedTicket | null): TicketLinks => {
  const [, ...others] = chatTickets(item);

  return ticketFields(
    ticket ? [ticket, ...others.filter(({ key }) => key !== ticket.key)] : others,
  );
};

/** A chat's tickets after a links change, with its fields applied in order. */
export const relinkedTickets = (
  item: TicketLinks,
  {
    linkedTicket,
    linkedTickets,
    unlinkTicket,
  }: Pick<ItemLinks, 'linkedTicket' | 'linkedTickets' | 'unlinkTicket'>,
): TicketLinks => {
  const primary = linkedTicket === undefined ? item : withPrimaryTicket(item, linkedTicket);
  const added = (linkedTickets ?? []).reduce(withTicket, ticketFields(chatTickets(primary)));

  return unlinkTicket ? withoutTicket(added, unlinkTicket) : added;
};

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
    /** Background Visor reads with the first message and the page doesn't show. */
    context: z.optional(ContentSchema),
    /** The conversation a side chat is asked from, whose latest messages it reads as background. */
    sideOf: z.optional(z.string().check(z.maxLength(200), z.refine(isTaskKey))),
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
