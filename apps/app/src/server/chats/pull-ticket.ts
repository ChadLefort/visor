import type { Context } from '@earendil-works/chord/context';
import { PULL_REQUEST_URL } from '@visor/shared/github';

import type { GithubPanel } from '~/server/github/panel';
import type { FindTicket } from '~/server/jira/tickets';
import { ItemDoc } from '~/server/workflow/documents';
import type { Engine } from '~/server/workflow/engine';

import { submitLinkNote, ticketContext } from './links';

// How long the read in the background waits on GitHub before giving up.
const READ_MS = 30_000;

type PullTicketOptions = {
  engine: () => Engine;
  readPull: GithubPanel['readPull'];
  findTicket: FindTicket;
  context: Context;
};

/**
 * Links the Jira ticket a chat's pull request is named after, as the agent would, once GitHub says.
 * A ticket the owner or the agent linked first stays.
 */
export const createPullTicketLinker =
  ({ engine, readPull, findTicket, context }: PullTicketOptions) =>
  async (chat: string, url: string) => {
    const pull = PULL_REQUEST_URL.exec(url);

    if (!pull) return;

    const detail = await readPull(
      `${pull[1]}/${pull[2]}`,
      Number(pull[3]),
      AbortSignal.timeout(READ_MS),
    );

    const key = await findTicket(detail.pull.branch, detail.pull.title);

    if (!key) return;

    const conversation = await engine().conversationFor(chat);

    const linked = await conversation.commit(async (tx) => {
      const { item } = await tx.doc(ItemDoc, conversation.id);

      if (!item || item.linkedTicket) return false;

      item.linkedTicket = { key };
      item.updatedAt = new Date().toISOString();

      return true;
    }, context);

    if (!linked) return;

    // The first message went without it, so the agent hears in a note at its next step.
    await submitLinkNote(conversation, `ticket-context:${chat}`, ticketContext({ key }), context);
  };
