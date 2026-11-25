import { createHash } from 'node:crypto';

import type { Context } from '@earendil-works/chord/context';
import { AgentDoc, type Conversation } from '@earendil-works/pi-durable';
import {
  type LinkedChat,
  type LinkedChatRequest,
  LinkedChatsRequestSchema,
  type LinkedChatState,
  type LinkMember,
} from '@visor/shared/link';
import { parseRequest, WorkflowControlError } from '@visor/shared/responses';
import {
  type AgentSettings,
  type LinkedFrom,
  type ModelChoice,
  modelReference,
  type Ticket,
  type TicketState,
} from '@visor/shared/types';

import { configureModel } from '@/server/antigravity/prepare';
import { requireItem } from '@/server/workflow/documents';

/** Where a chat another linked instance asked for came from, which it reports back to. */
export const linkedFromOf = (caller: LinkMember, { origin }: LinkedChatRequest): LinkedFrom => ({
  instance: { url: caller.url, name: caller.name },
  chat: { key: origin.key, summary: origin.summary, path: origin.path },
});

const startedBy = (ticket: Pick<Ticket, 'linkedFrom'>, caller: LinkMember, origin: string) =>
  ticket.linkedFrom?.instance.url === caller.url && ticket.linkedFrom.chat.key === origin;

type LinkedFromOptions = {
  conversationFor: (key: string) => Promise<Conversation>;
  /** These conversations as the board reads them, without any that are gone. */
  tickets: (keys: string[]) => Promise<TicketState[]>;
  /** A model another instance names, as this one runs it, or why it can't. */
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

/**
 * The side of linked chats on the instance that runs them: marking where each came from, carrying
 * one on when the conversation that started it asks, and saying how they're getting on.
 */
export const createLinkedFrom = (options: LinkedFromOptions) => {
  const { conversationFor, context } = options;

  return {
    /** Marks a chat with the conversation on another instance that asked for it. */
    mark: async (chat: string, from: LinkedFrom) => {
      const conversation = await conversationFor(chat);

      await conversation.commit(async (tx) => {
        (await requireItem(tx, conversation.id)).linkedFrom = from;
      }, context);
    },
    /**
     * Carries on a chat the same conversation started here: brought back if archived, on the model
     * it names if that's another, with the prompt as its next message.
     */
    carryOn: async (
      caller: LinkMember,
      request: LinkedChatRequest & { continue: string },
    ): Promise<LinkedChat> => {
      const conversation = await conversationFor(request.continue);
      const settings = request.model ? await options.settingsFor(request.model) : undefined;

      const chat = await conversation.commit(async (tx) => {
        const item = await requireItem(tx, conversation.id);

        if (!startedBy(item, caller, request.origin.key))
          throw new WorkflowControlError(
            'invalid-request',
            "That chat wasn't started from this conversation.",
          );

        const { model, thinkingLevel } = await tx.doc(AgentDoc, conversation.id);

        const changed =
          settings &&
          (model?.provider !== settings.provider ||
            model.modelId !== settings.modelId ||
            thinkingLevel !== settings.thinkingLevel);

        // As the model picker switches it: the conversation keeps everything it has.
        if (changed)
          await configureModel(tx, conversation.id, {
            model: { provider: settings.provider, modelId: settings.modelId },
            thinkingLevel: settings.thinkingLevel,
          });

        return { key: item.key, summary: item.summary };
      }, context);

      await options.unarchive(chat.key);
      await conversation.submit(
        {
          type: 'input',
          content: request.prompt,
          requestId: requestIdOf(caller, request),
          whenBusy: 'followUp',
        },
        context,
      );

      return chat;
    },
    /** How the chats a conversation on the calling instance started here are getting on. */
    states: async (caller: LinkMember, input: unknown): Promise<LinkedChatState[]> => {
      const { origin, keys } = parseRequest(
        LinkedChatsRequestSchema,
        input,
        'Send the conversation and the chats it started.',
      );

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
