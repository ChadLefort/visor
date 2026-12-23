import { createHash } from 'node:crypto';

import type { Context } from '@earendil-works/chord/context';
import { AgentDoc } from '@earendil-works/pi-durable';
import type { Conversation } from '@earendil-works/pi-durable';
import type { LinkedFrom, Ticket, TicketState } from '@visor/shared/chats/ticket';
import { LinkedChatsRequestSchema } from '@visor/shared/link/link';
import type {
  LinkedChat,
  LinkedChatRequest,
  LinkedChatState,
  LinkMember,
} from '@visor/shared/link/link';
import { modelReference } from '@visor/shared/models/model-options';
import type { AgentSettings, ModelChoice } from '@visor/shared/models/model-options';
import { parseRequest, RequestError } from '@visor/shared/responses';

import { configureModel } from '~/server/models/agent-model';
import { requireItem } from '~/server/workflow/documents';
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

type LinkedFromOptions = {
  conversationFor: (key: string) => Promise<Conversation>;
  tickets: (keys: string[]) => Promise<TicketState[]>;
  settingsFor: (model: ModelChoice) => Promise<AgentSettings>;
  unarchive: (key: string) => Promise<unknown>;
  context: Context;
};

// One message for each time the asking instance sends it, however often a lost answer retries it.
const requestIdOf = (caller: LinkMember, { origin, idempotencyKey }: LinkedChatRequest) =>
  idempotencyKey
    ? `linked-continue:${createHash('sha256')
        .update(JSON.stringify([caller.url, origin.key, idempotencyKey]))
        .digest('hex')}`
    : `linked-continue:${crypto.randomUUID()}`;

export const createLinkedFrom = (options: LinkedFromOptions) => {
  const { conversationFor, context } = options;

  return {
    mark: async (chat: string, from: LinkedFrom) => {
      const conversation = await conversationFor(chat);

      await conversation.commit(async (tx) => {
        (await requireItem(tx, conversation.id)).linkedFrom = from;
      }, context);
    },
    carryOn: async (
      caller: LinkMember,
      request: LinkedChatRequest & { continue: string },
    ): Promise<LinkedChat> => {
      const conversation = await conversationFor(request.continue);
      const settings = request.model ? await options.settingsFor(request.model) : undefined;
      const requestId = requestIdOf(caller, request);

      const chat = await conversation.commit(async (tx) => {
        const item = await requireItem(tx, conversation.id);

        if (!startedBy(item, caller, request.origin.key)) {
          throw new RequestError(
            'invalid-request',
            "That chat wasn't started from this conversation.",
          );
        }

        if (!(await tx.submissionByRequest(conversation.id, requestId))) {
          await hearWord(tx, item, requestId, request.word && receivedWord(request.word));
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

        return { key: item.key, summary: item.summary };
      }, context);

      await options.unarchive(chat.key);
      await conversation.submit(
        {
          type: 'input',
          content: request.prompt,
          requestId,
          whenBusy: 'followUp',
        },
        context,
      );

      return chat;
    },
    states: async (
      caller: LinkMember,
      { origin, keys }: LinkedChatsAsk,
    ): Promise<LinkedChatState[]> => {
      const tickets = (await options.tickets(keys)).filter((ticket) =>
        startedBy(ticket, caller, origin),
      );

      return Promise.all(
        tickets.map(async ({ key, summary, status, archivedAt, updatedAt }) => {
          const chat = await conversationFor(key);

          const model = await chat.commit(async (tx) => {
            const agent = (await tx.doc(AgentDoc, chat.id)).model;

            return agent && modelReference(agent.provider, agent.modelId);
          }, context);

          return {
            key,
            summary,
            status,
            ...(model ? { model } : {}),
            ...(archivedAt ? { archived: true as const } : {}),
            updatedAt,
          };
        }),
      );
    },
  };
};

export type LinkedFromService = ReturnType<typeof createLinkedFrom>;
