import { defineDoc } from '@earendil-works/pi-durable';
import type { ConversationId, Tx } from '@earendil-works/pi-durable';
import type { CreateTicket } from '@visor/shared/chats/ticket';
import type { ExternalLink } from '@visor/shared/ci/external-links';

import { LATEST_DOC_OPTIONS } from '~/server/database/document-options';
import { jiraBrowseLink } from '~/server/integrations/external-links';

const observed = new WeakMap<CreateTicket, ExternalLink>();

export const rememberJiraSource = (
  ticket: CreateTicket,
  issue: { key?: unknown; url?: unknown; self?: unknown },
  server?: unknown,
) => {
  const link = jiraBrowseLink(ticket.key, issue, server);

  if (link.state === 'available') observed.set(ticket, link);
};

export const JiraSourceLinkDoc = defineDoc<{ key?: string; link?: ExternalLink }>({
  kind: 'sdlc.jira-source-link',
  version: 1,
  ...LATEST_DOC_OPTIONS,
  initial: () => ({}),
});

// HTTP request properties cannot manufacture the parser's server-only admission provenance.
export const recordJiraAdmission = async (tx: Tx, owner: ConversationId, ticket: CreateTicket) => {
  const link = observed.get(ticket);

  if (
    !link ||
    link.state !== 'available' ||
    jiraBrowseLink(ticket.key, { key: ticket.key, url: link.url }).state !== 'available'
  ) {
    return;
  }

  const doc = await tx.doc(JiraSourceLinkDoc, owner);

  doc.key = ticket.key;
  doc.link = link;
};
