import type { Context } from '@earendil-works/chord/context';
import { AgentDoc } from '@earendil-works/pi-durable';
import type { ConversationId, Harness } from '@earendil-works/pi-durable';
import { isChat } from '@visor/shared/chats/ticket';
import { RequestError } from '@visor/shared/responses';
import { isTaskKey } from '@visor/shared/tasks/local-tasks';

import { BoardDoc, ItemDoc } from '~/server/workflow/documents';

import { capturePiForkSource } from './context';

export const createPiForkCapture =
  (input: {
    harness: Harness;
    rootId: ConversationId;
    context: Context;
    captureCwd: string;
    serialize: <T>(ticketKey: string, read: () => Promise<T>) => Promise<T>;
  }) =>
  (ticketKey: string) =>
    input.serialize(ticketKey, async () => {
      if (!isTaskKey(ticketKey)) throw new RequestError('not-found', 'Ticket not found.');

      const board = await input.harness.snapshot(BoardDoc, input.rootId, input.context);
      const id = board?.tickets[ticketKey];

      if (!id) throw new RequestError('not-found', 'Ticket not found.');

      const stored = await input.harness.snapshot(ItemDoc, id, input.context);

      if (!stored?.item || stored.item.key !== ticketKey || stored.item.conversationId !== id) {
        throw new Error('The ticket main conversation could not be verified.');
      }

      const conversation = await input.harness.conversation(id, input.context);

      if (!conversation) throw new RequestError('not-found', 'Ticket not found.');

      const agent = await input.harness.snapshot(AgentDoc, id, input.context);

      if (!agent?.model || !agent.thinkingLevel) {
        throw new Error('The main conversation has no recorded model and thinking selection.');
      }

      const source = await capturePiForkSource(
        conversation,
        input.context,
        agent,
        input.captureCwd,
      );

      // A chat's key means nothing in Pi's session picker; its title does.
      return isChat(stored.item) ? { ...source, name: stored.item.summary } : source;
    });
