import { createHash } from 'node:crypto';

import type { ProxyAssistantMessageEvent } from '@earendil-works/pi-agent-core';
import type {
  Api,
  AssistantMessage,
  AssistantMessageEvent,
  Message,
  Model,
  Models,
  SimpleStreamOptions,
} from '@earendil-works/pi-ai';
import { calculateCost } from '@earendil-works/pi-ai/models';
import {
  calculateContextTokens,
  estimateContextTokens,
  estimateMessageTokens,
} from '@earendil-works/pi-ai/utils/estimate';
import { getLogger } from '@logtape/logtape';
import { maskSecrets } from '@visor/shared/secret-text';

import { supportsFast, withFastTier } from '~/server/models/fast-mode';

import { PING, PING_MS } from './call';
import type { ModelCall } from './call';
import { historyFor, noUsage, replayRecordOf } from './history';
import type { Offer } from './offers';

const logger = getLogger(['visor', 'vm-models']);

const FAILED = 'Visor on your computer couldn’t run this model.';

// oxlint-disable-next-line visor/comments -- pi-claude-code and other providers keep a session's state under this name
/** A session no other VM and no chat on this computer can have, whatever name the VM gives. */
const sessionFor = (vm: string, sessionId: string) =>
  `vm-${createHash('sha256').update(vm).digest('hex').slice(0, 12)}-${sessionId}`;

const optionsFor = (
  vm: string,
  { fast, call: { options } }: ModelCall,
  model: Model<Api>,
  signal: AbortSignal,
): SimpleStreamOptions => {
  const { sessionId, maxTokens, ...asked } = options;

  return {
    ...asked,
    ...(maxTokens ? { maxTokens: Math.min(maxTokens, model.maxTokens || maxTokens) } : {}),
    ...(sessionId ? { sessionId: sessionFor(vm, sessionId) } : {}),
    ...(fast && supportsFast(model) ? { onPayload: withFastTier } : {}),
    signal,
  };
};

const refusal = (errorMessage: string): ProxyAssistantMessageEvent => ({
  type: 'error',
  reason: 'error',
  errorMessage,
  usage: noUsage(),
});

type Sent = ProxyAssistantMessageEvent | { type: 'done' | 'error'; message: AssistantMessage };

const ADDRESSES = [
  /\b[a-z][\w+.-]*:\/\/[^\s"'<>]+/gi,
  /\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g,
  /(?<=\b(?:ENOTFOUND|EAI_AGAIN|ECONNREFUSED|ECONNRESET|ETIMEDOUT) )\S+/g,
];

const REASON_LENGTH = 2000;

const cutAtWord = (text: string) =>
  text.length > REASON_LENGTH ? `${text.slice(0, REASON_LENGTH).replace(/\S+$/, '')}…` : text;

const withoutPrivate = (text: string) =>
  ADDRESSES.reduce(
    (left, address) => left.replace(address, '[address]'),
    maskSecrets(cutAtWord(text)),
  );

// oxlint-disable-next-line visor/comments -- pi-ai puts stack traces and addresses in an error's diagnostics
const finished = ({
  diagnostics,
  errorMessage,
  ...message
}: AssistantMessage): AssistantMessage => {
  const record = replayRecordOf(diagnostics);

  return {
    ...message,
    ...(errorMessage === undefined ? {} : { errorMessage: withoutPrivate(errorMessage) }),
    ...(record.length ? { diagnostics: record } : {}),
  };
};

const blockAt = ({ partial, contentIndex }: { partial: AssistantMessage; contentIndex: number }) =>
  partial.content[contentIndex];

const endedWith = (
  event: Extract<AssistantMessageEvent, { type: 'text_end' | 'thinking_end' }>,
) => {
  const block = blockAt(event);

  if (block?.type === 'text') return block.textSignature;

  return block?.type === 'thinking' ? block.thinkingSignature : undefined;
};

const sentAs = (event: AssistantMessageEvent): Sent | undefined => {
  switch (event.type) {
    case 'start':
      return { type: 'start' };
    case 'text_end':
    case 'thinking_end':
      return {
        type: event.type,
        contentIndex: event.contentIndex,
        contentSignature: endedWith(event),
      };
    case 'toolcall_start': {
      const { contentIndex } = event;
      const call = blockAt(event);

      return call?.type === 'toolCall'
        ? { type: event.type, contentIndex, id: call.id, toolName: call.name }
        : undefined;
    }
    case 'done':
      // oxlint-disable-next-line visor/comments -- how pi-ai's deferred replies work
      // Nothing asks for a deferred reply, which only the provider that made it could fetch later.
      if (event.reason === 'deferred') return refusal(FAILED);

      return {
        type: 'done',
        reason: event.reason,
        usage: event.message.usage,
        message: finished(event.message),
      };
    case 'error': {
      const message = finished(event.error);

      return {
        type: 'error',
        reason: event.reason,
        errorMessage: message.errorMessage,
        usage: message.usage,
        message,
      };
    }
    default: {
      const { partial: _partial, ...rest } = event;

      return rest;
    }
  }
};

// oxlint-disable-next-line visor/comments -- OpenAI reports what a reply used only in its last event
const usedBy = (
  model: Model<Api>,
  messages: Message[],
  message: AssistantMessage,
): AssistantMessage => {
  if (calculateContextTokens(message.usage) || !message.content.length) return message;

  const input = estimateContextTokens(messages).tokens;
  const output = estimateMessageTokens(message);
  const usage = { ...noUsage(), input, output, totalTokens: input + output };

  calculateCost(model, usage);

  return { ...message, usage };
};

export type RunCall = {
  models: Models;
  offered: (model: ModelCall['call']['model']) => Promise<Offer>;
  counted: (model: Model<Api>, message: AssistantMessage) => Promise<void>;
  signal: AbortSignal;
  pingMs?: number;
};

const encoder = new TextEncoder();

// oxlint-disable-next-line visor/comments -- providers charge for a reply that's stopped halfway
/**
 * Runs a VM's call on this computer's own models. The model is looked up here, so nothing of the VM's
 * own model object counts. It reads the reply to its end even when nobody waits for it any more,
 * because what was used by then still counts.
 */
export const runCall = (
  vm: string,
  asked: ModelCall,
  { models, offered, counted, signal, pingMs = PING_MS }: RunCall,
) => {
  const stop = new AbortController();
  const over = AbortSignal.any([signal, stop.signal]);
  const { promise: ended, resolve: end } = Promise.withResolvers<void>();

  const run = async (send: (event: Sent) => void) => {
    const offer = await offered(asked.call.model);

    if ('refused' in offer) return send(refusal(offer.refused));

    const { model } = offer;
    const messages = historyFor(asked.call.context, model);

    const events = models.streamSimple(model, { messages }, optionsFor(vm, asked, model, over));

    for await (const event of events) {
      if (event.type === 'done') await counted(model, event.message);
      else if (event.type === 'error') await counted(model, usedBy(model, messages, event.error));

      const sent = sentAs(event);

      if (sent) send(sent);
    }
  };

  const reply = new ReadableStream<Uint8Array>({
    start: (controller) => {
      const write = (text: string) => {
        if (!over.aborted) controller.enqueue(encoder.encode(text));
      };

      const send = (event: Sent) => write(`data: ${JSON.stringify(event)}\n\n`);
      const pinging = setInterval(() => write(PING), pingMs);

      write(PING);

      void run(send)
        .catch((error: unknown) => {
          logger.warning('Couldn’t run a model for the VM at {vm}: {kind}', {
            vm,
            kind: error instanceof Error ? error.name : typeof error,
          });
          send(refusal(FAILED));
        })
        .finally(() => {
          clearInterval(pinging);

          if (!stop.signal.aborted) controller.close();

          end();
        });
    },
    cancel: () => stop.abort(),
  });

  return { reply, ended };
};
