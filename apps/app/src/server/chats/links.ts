import type { Context } from '@earendil-works/chord/context';
import type { Conversation } from '@earendil-works/pi-durable';
import type { ItemLinks } from '@visor/shared/chats';
import type { Ticket } from '@visor/shared/types';

/** A note for the agent that a ticket was linked after the chat began, which the transcript hides. */
export const TICKET_CONTEXT_ENTRY = 'visor.ticket-context';

/** How the agent hears which Jira ticket a chat is about. */
export const ticketContext = ({ key, summary }: NonNullable<Ticket['linkedTicket']>) =>
  `This chat is about Jira ${key}${summary ? ` (${summary})` : ''}. Read it with the jira CLI when you need details.`;

export const pullContext = (url: string) => `This chat is about pull request ${url}.`;

// What the owner changed in a chat's links, as the agent reads it.
const ownerLinkContext = ({ linkedTicket, pullRequest, unlinkPullRequest }: ItemLinks) =>
  [
    linkedTicket && ticketContext(linkedTicket),
    linkedTicket === null && 'The owner unlinked the Jira ticket from this chat.',
    pullRequest && pullContext(pullRequest.url),
    pullRequest === null && "The owner unlinked this chat's pull request.",
    unlinkPullRequest && `The owner unlinked pull request ${unlinkPullRequest} from this chat.`,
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

/** The note for links the owner set on a chat that already started, if they changed anything. */
export const noteOwnerLinks = async (
  conversation: Conversation,
  links: ItemLinks,
  context: Context,
) => {
  const content = ownerLinkContext(links);

  if (content)
    await submitLinkNote(conversation, `link-context:${crypto.randomUUID()}`, content, context);
};

/** A summary that says nothing is left out. */
export const normalizedLinks = ({
  linkedTicket,
  pullRequest,
  unlinkPullRequest,
}: ItemLinks): ItemLinks => ({
  ...(linkedTicket === undefined
    ? {}
    : {
        linkedTicket: linkedTicket && {
          key: linkedTicket.key,
          ...(linkedTicket.summary ? { summary: linkedTicket.summary } : {}),
        },
      }),
  ...(pullRequest === undefined ? {} : { pullRequest }),
  ...(unlinkPullRequest === undefined ? {} : { unlinkPullRequest }),
});
