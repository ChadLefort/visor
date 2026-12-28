import { createHash } from 'node:crypto';

import type { ProxyAssistantMessageEvent } from '@earendil-works/pi-agent-core';
import type {
  Api,
  AssistantMessage,
  AssistantMessageEvent,
  Model,
  Models,
  SimpleStreamOptions,
} from '@earendil-works/pi-ai';
import { getLogger } from '@logtape/logtape';
import { GEMINI_IN_VMS, NOT_IN_VM, runsInVm } from '@visor/shared/vms/vm-models';

import { supportsFast, withFastTier } from '~/server/models/fast-mode';

import { PING, PING_MS } from './call';
import type { ModelCall } from './call';
import { historyFor, noUsage, replayRecordOf } from './history';

const logger = getLogger(['visor', 'vm-models']);

const NOT_SET_UP = 'This model isn’t set up in Visor on your computer. Pick another model.';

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
  const { sessionId, ...asked } = options;

  return {
    ...asked,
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

// oxlint-disable-next-line visor/comments -- pi-ai puts stack traces and addresses in an error's diagnostics
const finished = ({ diagnostics, ...message }: AssistantMessage): AssistantMessage => {
  const record = replayRecordOf(diagnostics);

  return { ...message, ...(record.length ? { diagnostics: record } : {}) };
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
    case 'error':
      return {
        type: 'error',
        reason: event.reason,
        errorMessage: event.error.errorMessage,
        usage: event.error.usage,
        message: finished(event.error),
      };
    default: {
      const { partial: _partial, ...rest } = event;

      return rest;
    }
  }
};

export type RunCall = {
  models: () => Models;
  offered: (model: ModelCall['call']['model']) => Promise<Model<Api> | undefined>;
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

  const run = async (send: (event: Sent) => void) => {
    const model = await offered(asked.call.model);

    if (!model) {
      return send(
        refusal(runsInVm(asked.call.model) ? NOT_SET_UP : `${NOT_IN_VM}. ${GEMINI_IN_VMS}`),
      );
    }

    const events = models().streamSimple(
      model,
      { messages: historyFor(asked.call.context, model) },
      optionsFor(vm, asked, model, AbortSignal.any([signal, stop.signal])),
    );

    for await (const event of events) {
      if (event.type === 'done') await counted(model, event.message);
      else if (event.type === 'error') await counted(model, event.error);

      const sent = sentAs(event);

      if (sent) send(sent);
    }
  };

  return new ReadableStream<Uint8Array>({
    start: (controller) => {
      const write = (text: string) => {
        if (!stop.signal.aborted) controller.enqueue(encoder.encode(text));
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
        });
    },
    cancel: () => stop.abort(),
  });
};
