import { createHash } from 'node:crypto';

import type { Context } from '@earendil-works/chord/context';
import { AgentDoc } from '@earendil-works/pi-durable';
import type { Conversation } from '@earendil-works/pi-durable';
import type { LinkedFrom, Ticket, TicketState } from '@visor/shared/chats/ticket';
import { LINKED_ASKS_KEPT, LinkedChatsRequestSchema } from '@visor/shared/link/link';
import type {
  LinkedChat,
  LinkedChatRequest,
  LinkedChatState,
  LinkMember,
  PassedWord,
} from '@visor/shared/link/link';
import { modelReference } from '@visor/shared/models/model-options';
import type { AgentSettings, ModelChoice } from '@visor/shared/models/model-options';
import { parseRequest, RequestError } from '@visor/shared/responses';

import { configureModel } from '~/server/models/agent-model';
import { requireItem } from '~/server/workflow/documents';
import type { StoredItem } from '~/server/workflow/documents';
import { hearWord, receivedWord } from '~/server/workflow/owners-word';

export const linkedFromOf = (caller: LinkMember, { origin }: LinkedChatRequest): LinkedFrom => ({
  instance: { url: caller.url, name: caller.name },
  chat: { key: origin.key, summary: origin.summary, path: origin.path },
});

export const parseLinkedChatsAsk = (input: unknown) =>
  parseRequest(LinkedChatsRequestSchema, input, 'Send the conversation and the chats it started.');

export type LinkedChatsAsk = ReturnType<typeof parseLinkedChatsAsk>;

const startedBy = (ticket: Pick<Ticket, 'linkedFrom'>, caller: LinkMember, origin: string) =>
  ticket.linkedFrom?.instance.url === caller.url && ticket.linkedFrom.chat.key === origin;

export const requireStartedBy = (
  ticket: Pick<Ticket, 'linkedFrom'>,
  caller: LinkMember,
  origin: string,
) => {
  if (!startedBy(ticket, caller, origin)) {
    throw new RequestError('invalid-request', "That chat wasn't started from this conversation.");
  }
};

type LinkedMessage = {
  key: string;
  content: string;
  requestId: string;
  word?: PassedWord | undefined;
  model?: ModelChoice | undefined;
};

type LinkedTicket = Pick<
  TicketState,
  'key' | 'summary' | 'status' | 'archivedAt' | 'updatedAt' | 'ended'
>;

type LinkedFromOptions = {
  conversationFor: (key: string) => Promise<Conversation>;
  tickets: (keys: string[]) => Promise<TicketState[]>;
  vmTickets: (keys: string[]) => Promise<Ticket[]>;
  settingsFor: (model: ModelChoice) => Promise<AgentSettings>;
  unarchive: (key: string) => Promise<unknown>;
  context: Context;
};

// One message for each time the asking instance sends it, however often a lost answer retries it.
export const requestIdOf = (caller: LinkMember, { origin, idempotencyKey }: LinkedChatRequest) =>
  idempotencyKey
    ? `linked-continue:${createHash('sha256')
        .update(JSON.stringify([caller.url, origin.key, idempotencyKey]))
        .digest('hex')}`
    : `linked-continue:${crypto.randomUUID()}`;

const stateOf = (
  { key, summary, status, archivedAt, updatedAt, ended }: LinkedTicket,
  model?: string,
): LinkedChatState => ({
  key,
  summary,
  status,
  ...(model ? { model } : {}),
  ...(archivedAt ? { archived: true as const } : {}),
  updatedAt: ended?.at ?? updatedAt,
});

export const createLinkedFrom = (options: LinkedFromOptions) => {
  const { conversationFor, context } = options;

  const send = async (
    { key, content, requestId, word, model: choice }: LinkedMessage,
    check?: (item: StoredItem) => void,
  ): Promise<LinkedChat> => {
    const conversation = await conversationFor(key);
    const settings = choice ? await options.settingsFor(choice) : undefined;

    const chat = await conversation.commit(async (tx) => {
      const item = await requireItem(tx, conversation.id);

      check?.(item);

      if (!(await tx.submissionByRequest(conversation.id, requestId))) {
        await hearWord(tx, item, requestId, word && receivedWord(word));
      }

      if (!item.linkedAsks?.includes(requestId)) {
        item.linkedAsks = [...(item.linkedAsks ?? []), requestId].slice(-LINKED_ASKS_KEPT);
      }

      const { model, thinkingLevel } = await tx.doc(AgentDoc, conversation.id);

      const changed =
        settings &&
        (model?.provider !== settings.provider ||
          model.modelId !== settings.modelId ||
          thinkingLevel !== settings.thinkingLevel);

      if (changed) {
        await configureModel(tx, conversation.id, {
          model: { provider: settings.provider, modelId: settings.modelId },
          thinkingLevel: settings.thinkingLevel,
        });
      }

      return { key: item.key, summary: item.summary, message: requestId };
    }, context);

    await options.unarchive(chat.key);
    await conversation.submit({ type: 'input', content, requestId, whenBusy: 'followUp' }, context);

    return chat;
  };

  return {
    send,
    mark: async (chat: string, from: LinkedFrom) => {
      const conversation = await conversationFor(chat);

      await conversation.commit(async (tx) => {
        (await requireItem(tx, conversation.id)).linkedFrom = from;
      }, context);
    },
    carryOn: (caller: LinkMember, request: LinkedChatRequest & { continue: string }) =>
      send(
        {
          key: request.continue,
          content: request.prompt,
          requestId: requestIdOf(caller, request),
          word: request.word,
          model: request.model,
        },
        (item) => requireStartedBy(item, caller, request.origin.key),
      ),
    states: async (
      caller: LinkMember,
      { origin, keys }: LinkedChatsAsk,
    ): Promise<LinkedChatState[]> => {
      const mine = (ticket: Pick<Ticket, 'linkedFrom'>) => startedBy(ticket, caller, origin);
      const inVms = (await options.vmTickets(keys)).filter(mine).map((ticket) => stateOf(ticket));
      const tickets = (await options.tickets(keys)).filter(mine);

      const here = await Promise.all(
        tickets.map(async (ticket) => {
          const chat = await conversationFor(ticket.key);

          const model = await chat.commit(async (tx) => {
            const agent = (await tx.doc(AgentDoc, chat.id)).model;

            return agent && modelReference(agent.provider, agent.modelId);
          }, context);

          return stateOf(ticket, model);
        }),
      );

      return [...here, ...inVms];
    },
  };
};

export type LinkedFromService = ReturnType<typeof createLinkedFrom>;
