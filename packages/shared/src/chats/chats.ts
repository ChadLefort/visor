import * as z from 'zod/mini';

import { FileMentionsSchema } from '../code/file-mentions';
import { MessageMentionsSchema } from '../composer/mentions';
import { parsePullUrl, PULL_REQUEST_URL } from '../github/github';
import { ImageAttachmentsSchema } from '../images/attachments';
import { JIRA_KEY } from '../jira/jira-panel';
import { chatPageAt } from '../link/vm-address';
import { AgentSettingsSchema } from '../models/model-options';
import { isTaskKey } from '../tasks/local-tasks';
import { PlanningSourceSchema } from '../todos/planning';
import type { PlanningSource } from '../todos/planning';
import { NEW_VM, VmFolderSchema } from '../vms/vm-protocol';
import { withError } from '../wire';
import { HandOffInputSchema } from './hand-offs';
import { MAX_MESSAGE_LENGTH } from './messages';
import { WorkspaceRuntimeInputSchema } from './ticket';

export const MAX_CHAT_LINKS = 20;

export const MAX_TICKET_SUMMARY = 300;

const TicketLinkSchema = z.object({
  key: z.string().check(z.regex(JIRA_KEY)),
  summary: z.optional(z.string().check(z.maxLength(MAX_TICKET_SUMMARY))),
});

export const ticketLink = (key: string, summary?: string) => {
  const short = summary?.slice(0, MAX_TICKET_SUMMARY);

  return { key, ...(short ? { summary: short } : {}) };
};

const PullLinkSchema = z.codec(
  z.string().check(z.regex(PULL_REQUEST_URL)),
  z.object({ number: z.number(), url: z.string() }),
  {
    decode: (url) => ({ number: Number(parsePullUrl(url)?.number), url }),
    encode: ({ url }) => url,
  },
);

// oxlint-disable-next-line visor/comments -- older Visors read only the single fields
/**
 * Links to change; a missing field leaves that link alone. `linkedTicket` sets the chat's primary
 * ticket, the one its branch and checks follow, or with null takes it off and the next one linked
 * takes its place. `linkedTickets` adds tickets beside it and `unlinkTicket` takes one off. A pull
 * request, alone or in `pullRequests`, adds to the ones already linked, and `unlinkPullRequest`
 * takes one off. `guidedReview` adds a pull request marked as the one the chat is a guided review
 * of. Older instances read only the single fields.
 */
export const ItemLinksSchema = z.object({
  linkedTicket: z.optional(z.nullable(TicketLinkSchema)),
  linkedTickets: z.optional(z.array(TicketLinkSchema).check(z.maxLength(MAX_CHAT_LINKS))),
  unlinkTicket: z.optional(z.string().check(z.regex(JIRA_KEY))),
  pullRequest: z.optional(z.nullable(PullLinkSchema)),
  pullRequests: z.optional(z.array(PullLinkSchema).check(z.maxLength(MAX_CHAT_LINKS))),
  unlinkPullRequest: z.optional(z.string().check(z.regex(PULL_REQUEST_URL))),
  guidedReview: z.optional(PullLinkSchema),
});

export type ItemLinks = z.infer<typeof ItemLinksSchema>;

type LinkedTicket = { key: string; summary?: string };

type TicketLinks = { linkedTicket?: LinkedTicket; linkedTickets?: LinkedTicket[] };

export const chatTickets = ({ linkedTicket, linkedTickets }: TicketLinks): LinkedTicket[] => {
  const all = [...(linkedTicket ? [linkedTicket] : []), ...(linkedTickets ?? [])];

  return all.filter((ticket, index) => all.findIndex(({ key }) => key === ticket.key) === index);
};

const ticketFields = ([primary, ...others]: LinkedTicket[]): TicketLinks => ({
  ...(primary ? { linkedTicket: primary } : {}),
  ...(others.length ? { linkedTickets: others } : {}),
});

const withTicket = (item: TicketLinks, ticket: LinkedTicket): TicketLinks => {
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

const withoutTicket = (item: TicketLinks, key: string): TicketLinks =>
  ticketFields(chatTickets(item).filter((ticket) => ticket.key !== key));

export const withPrimaryTicket = (item: TicketLinks, ticket: LinkedTicket | null): TicketLinks => {
  const [, ...others] = chatTickets(item);

  return ticketFields(
    ticket ? [ticket, ...others.filter(({ key }) => key !== ticket.key)] : others,
  );
};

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

export const ITEM_LINKS_ERROR = `Link a Jira key with an optional summary of up to ${MAX_TICKET_SUMMARY} characters, or a github.com pull request URL.`;

export const MAX_CHAT_TITLE = 120;

export const RenameChatSchema = z.object({
  title: z.string().check(z.trim(), z.minLength(1), z.maxLength(MAX_CHAT_TITLE)),
});

export const RENAME_CHAT_ERROR = `Name the chat in up to ${MAX_CHAT_TITLE} characters.`;

const ContentSchema = z.string().check(z.maxLength(MAX_MESSAGE_LENGTH));

export const saysSomething = (input: {
  content: string;
  images?: unknown[];
  fileMentions?: unknown[];
}) =>
  Boolean(input.content.trim()) ||
  Boolean(input.images?.length) ||
  Boolean(input.fileMentions?.length);

// oxlint-disable-next-line visor/comments -- wire protocol field
/** Where work starts: null is this computer. Left out, the project decides. */
export const StartVmSchema = z.optional(
  z.nullable(z.union([VmFolderSchema.shape.folder, z.literal(NEW_VM)])),
);

export type StartVm = z.infer<typeof StartVmSchema>;

export const StartTicketInputSchema = z.extend(WorkspaceRuntimeInputSchema, { vm: StartVmSchema });

export type StartTicketInput = z.infer<typeof StartTicketInputSchema>;

export const NewChatSchema = z
  .object({
    content: ContentSchema,
    title: z.optional(RenameChatSchema.shape.title),
    images: z.optional(ImageAttachmentsSchema),
    fileMentions: z.optional(FileMentionsSchema),
    folder: z.optional(z.string()),
    mode: z.enum(['folder', 'worktree']),
    worktree: z.optional(z.string().check(z.maxLength(4096))),
    agent: z.optional(
      withError(AgentSettingsSchema, 'Provide provider, modelId, and a supported thinkingLevel.'),
    ),
    vm: StartVmSchema,
    links: z.optional(withError(ItemLinksSchema, ITEM_LINKS_ERROR)),
    handOff: z.optional(HandOffInputSchema),
    // oxlint-disable-next-line visor/comments -- wire protocol field for clients without mention parsing
    /**
     * Set by a client that sends the owner's typed text without working out its mentions, for the
     * server to read them from it.
     */
    readMentions: z.optional(z.literal(true)),
    mentions: z.optional(MessageMentionsSchema),
    planningSource: z.optional(PlanningSourceSchema),
    context: z.optional(ContentSchema),
    sideOf: z.optional(z.string().check(z.maxLength(200), z.refine(isTaskKey))),
  })
  .check(
    z.refine(saysSomething),
    z.refine(({ mode, folder: directory }) => mode !== 'worktree' || Boolean(directory)),
    z.refine(({ mode, worktree }) => worktree === undefined || mode === 'worktree'),
    z.refine(({ mode, worktree, vm }) => vm !== NEW_VM || (mode === 'worktree' && !worktree)),
  );

export type NewChatInput = z.infer<typeof NewChatSchema>;

export const NewChatPlaceSchema = z.object({
  folder: z.optional(z.string()),
  ticket: z.optional(TicketLinkSchema.shape.key),
  mode: z.enum(['folder', 'worktree']),
  worktree: z.optional(z.string().check(z.maxLength(4096))),
});

export type NewChatPlace = z.infer<typeof NewChatPlaceSchema>;

export const ticketPlace = (ticket: string): NewChatPlace => ({ ticket, mode: 'worktree' });

type StartedChat = {
  key: string;
  summary: string;
  instance?: { name: string; url: string };
  continued?: true;
};

export const startedChatText = ({ key, summary, instance, continued }: StartedChat) =>
  instance
    ? `${continued ? 'Continued' : 'Started'} the chat "${summary}" (${key}) on ${instance.name}: ${chatPageAt(instance.url, key)}. Its answer comes back here as a report when it finishes.`
    : `Started the chat "${summary}" (${key}). It works on its own; the owner sees it under Chats.`;

const STARTED =
  /^(Started|Continued) the chat "(.*)" \(([\w-]+)\)(?: on (.+): ((?:https?:\/\/[^/\s]+)?)\/chat\/[\w-]+)?\. /;

export const startedChat = (text: string): StartedChat | undefined => {
  const [, verb, summary, key, name, url] = STARTED.exec(text) ?? [];

  if (summary === undefined || !key) return undefined;

  if (!name || url === undefined) return verb === 'Started' ? { key, summary } : undefined;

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

  if (JIRA_KEY.test(link)) {
    return { kind: 'jira', label: link, links: { linkedTicket: { key: link } } };
  }

  const pull = parsePullUrl(link);

  if (pull) {
    return {
      kind: 'pull',
      label: `${pull.owner}/${pull.repo}#${pull.number}`,
      links: { pullRequest: link },
    };
  }

  const source = PlanningSourceSchema.safeParse({
    kind: link.startsWith('todo-') ? 'todo' : 'event',
    id: link,
  });

  return source.success
    ? { kind: source.data.kind, label: link, planningSource: source.data }
    : undefined;
};

export const RemoveConversationSchema = z.strictObject({
  runs: z.optional(z.boolean()),
  seen: z.optional(z.array(z.string().check(z.maxLength(300))).check(z.maxLength(200))),
});

export type RemoveConversation = z.infer<typeof RemoveConversationSchema>;

export const RemovableRunsSchema = z.object({
  runs: z.array(
    z.object({
      key: z.string(),
      title: z.string(),
      live: z.boolean(),
      instance: z.optional(z.string()),
    }),
  ),
  choice: z.optional(
    z.object({ label: z.string(), description: z.string(), off: z.string(), ticked: z.boolean() }),
  ),
});

export type RemovableRuns = z.infer<typeof RemovableRunsSchema>;

export const RemovedSchema = z.object({ ok: z.literal(true), stayed: z.array(z.string()) });
