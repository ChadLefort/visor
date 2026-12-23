import type { AssistantMessage } from '@earendil-works/pi-ai';
import { createAssistantMessageEventStream } from '@earendil-works/pi-ai/utils/event-stream';
import type { AssistantMessageEventStream } from '@earendil-works/pi-ai/utils/event-stream';

/** Before each reply, and between the end of its words and the tool it calls. */
const THINKING_MS = 300;
const STANDING_MS = 500;
const CHARACTERS_A_TOKEN = 4;
const CHUNK = 8;

/** Writes a finished answer the way a model does: its words at a steady pace, then its tool at once. */
const writeSteadily = async (
  out: AssistantMessageEventStream,
  message: AssistantMessage,
  tokensPerSecond: number,
  signal: AbortSignal | undefined,
) => {
  const partial: AssistantMessage = { ...message, content: [], stopReason: 'pending' };

  const show = (contentIndex: number, block: AssistantMessage['content'][number]) => {
    partial.content = partial.content.with(contentIndex, block);

    return { contentIndex, partial: { ...partial } };
  };

  await Bun.sleep(THINKING_MS);
  out.push({ type: 'start', partial: { ...partial } });

  for (const [index, block] of message.content.entries()) {
    if (block.type === 'text') {
      partial.content = [...partial.content, { type: 'text', text: '' }];
      out.push({ type: 'text_start', contentIndex: index, partial: { ...partial } });

      for (let end = 0; end < block.text.length && !signal?.aborted; end += CHUNK) {
        await Bun.sleep((CHUNK / CHARACTERS_A_TOKEN / tokensPerSecond) * 1000);

        out.push({
          type: 'text_delta',
          delta: block.text.slice(end, end + CHUNK),
          ...show(index, { type: 'text', text: block.text.slice(0, end + CHUNK) }),
        });
      }

      out.push({ type: 'text_end', content: block.text, ...show(index, block) });
    } else if (block.type === 'toolCall') {
      await Bun.sleep(STANDING_MS);
      partial.content = [...partial.content, block];

      const called = { contentIndex: index, partial: { ...partial } };

      for (const event of [
        { type: 'toolcall_start' as const, ...called },
        { type: 'toolcall_end' as const, toolCall: block, ...called },
      ]) {
        out.push(event);
      }
    }

    if (signal?.aborted) {
      const error: AssistantMessage = { ...partial, stopReason: 'aborted' };

      out.push({ type: 'error', reason: 'aborted', error });

      return;
    }
  }

  if (message.stopReason === 'stop' || message.stopReason === 'toolUse') {
    out.push({ type: 'done', reason: message.stopReason, message });
  } else out.end(message);
};

export const steady = (
  answer: AssistantMessageEventStream,
  tokensPerSecond: number,
  signal: AbortSignal | undefined,
) => {
  const out = createAssistantMessageEventStream();

  void answer.result().then((message) => writeSteadily(out, message, tokensPerSecond, signal));

  return out;
};
