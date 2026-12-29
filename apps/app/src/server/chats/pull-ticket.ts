import type { Context } from '@earendil-works/chord/context';
import { parsePullUrl } from '@visor/shared/github/github';

import type { GithubPanel } from '~/server/github/panel';
import type { FindTicket } from '~/server/jira/tickets';
import { ItemDoc } from '~/server/workflow/documents';
import type { Engine } from '~/server/workflow/engine';

import { submitLinkNote, ticketContext } from './links';

const READ_MS = 30_000;

type PullTicketOptions = {
  engine: () => Engine;
  readPull: GithubPanel['readPull'];
  findTicket: FindTicket;
  context: Context;
};

export const createPullTicketLinker =
  ({ engine, readPull, findTicket, context }: PullTicketOptions) =>
  async (chat: string, url: string) => {
    const pull = parsePullUrl(url);

    if (!pull) return;

    const detail = await readPull(
      { repository: `${pull.owner}/${pull.repo}`, number: Number(pull.number) },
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

    await submitLinkNote(conversation, `ticket-context:${chat}`, ticketContext({ key }), context);
  };
