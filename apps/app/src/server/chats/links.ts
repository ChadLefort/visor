import type { Context } from '@earendil-works/chord/context';
import type { Conversation } from '@earendil-works/pi-durable';
import { chatTickets } from '@visor/shared/chats/chats';
import type { ItemLinks } from '@visor/shared/chats/chats';
import type { Ticket } from '@visor/shared/chats/ticket';

/** A note for the agent that a ticket was linked after the chat began, which the transcript hides. */
export const TICKET_CONTEXT_ENTRY = 'visor.ticket-context';

export const ticketContext = ({ key, summary }: NonNullable<Ticket['linkedTicket']>) =>
  `This chat is about Jira ${key}${summary ? ` (${summary})` : ''}. Read it with the jira CLI when you need details.`;

const pullContext = (url: string) => `This chat is about pull request ${url}.`;

export const linkedContext = ({
  linkedTicket,
  linkedTickets,
  pullRequest,
  pullRequests,
  guidedReview,
}: ItemLinks) => [
  ...chatTickets({
    ...(linkedTicket ? { linkedTicket } : {}),
    ...(linkedTickets ? { linkedTickets } : {}),
  }).map(ticketContext),
  ...[
    ...new Set([
      guidedReview?.url,
      pullRequest?.url,
      ...(pullRequests ?? []).map(({ url }) => url),
    ]),
  ].flatMap((url) => (url ? [pullContext(url)] : [])),
];

const ownerLinkContext = (links: ItemLinks) =>
  [
    links.linkedTicket === null && "The owner unlinked this chat's primary Jira ticket.",
    links.unlinkTicket && `The owner unlinked Jira ${links.unlinkTicket} from this chat.`,
    ...linkedContext(links),
    links.pullRequest === null && "The owner unlinked this chat's pull request.",
    links.unlinkPullRequest &&
      `The owner unlinked pull request ${links.unlinkPullRequest} from this chat.`,
  ]
    .filter(Boolean)
    .join('\n');

/**
 * Tells the agent about a link at its next step. A note appends to the transcript, where a prompt
 * section turning up would send every one after it again.
 */
export const submitLinkNote = (
  conversation: Conversation,
  requestId: string,
  content: string,
  context: Context,
) =>
  conversation.submit(
    {
      type: 'write',
      requestId,
      entry: {
        kind: TICKET_CONTEXT_ENTRY,
        model: [{ role: 'user', content, timestamp: Date.now() }],
      },
    },
    context,
  );

export const noteOwnerLinks = async (
  conversation: Conversation,
  links: ItemLinks,
  context: Context,
) => {
  const content = ownerLinkContext(links);

  if (content) {
    await submitLinkNote(conversation, `link-context:${crypto.randomUUID()}`, content, context);
  }
};

const plainTicket = ({ key, summary }: { key: string; summary?: string }) => ({
  key,
  ...(summary ? { summary } : {}),
});

export const normalizedLinks = ({
  linkedTicket,
  linkedTickets,
  unlinkTicket,
  pullRequest,
  pullRequests,
  unlinkPullRequest,
  guidedReview,
}: ItemLinks): ItemLinks => ({
  ...(linkedTicket === undefined
    ? {}
    : { linkedTicket: linkedTicket && plainTicket(linkedTicket) }),
  ...(linkedTickets?.length ? { linkedTickets: linkedTickets.map(plainTicket) } : {}),
  ...(unlinkTicket === undefined ? {} : { unlinkTicket }),
  ...(pullRequest === undefined ? {} : { pullRequest }),
  ...(pullRequests?.length ? { pullRequests } : {}),
  ...(unlinkPullRequest === undefined ? {} : { unlinkPullRequest }),
  ...(guidedReview ? { guidedReview } : {}),
});
