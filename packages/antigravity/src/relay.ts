import { createHash } from 'node:crypto';

import {
  type AssistantMessage,
  type AssistantMessageEventStream,
  createAssistantMessageEventStream,
  type Message,
  type Model,
  type SimpleStreamOptions,
  type TranscriptContext,
} from '@earendil-works/pi-ai';
import { TurnDetailsSchema } from '@visor/shared/agent-turn';
import { readSendMessage } from '@visor/shared/send-notes';
import { TOOL_NAMES } from '@visor/shared/tool-catalog';

import type { TurnRequest } from './turn';

/** What the turn tool is asked to run: the request, less what only the chat knows. */
type TurnArguments = Pick<TurnRequest, 'message' | 'model' | 'history' | 'images'>;

const KEPT_LIMIT = 32_000;

type Content = Extract<Message, { content: unknown }>['content'];

const textOf = (content: Content) =>
  typeof content === 'string'
    ? content
    : content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n');

const imagesOf = (content: Content) =>
  typeof content === 'string'
    ? []
    : content.flatMap((block) =>
        block.type === 'image' ? [{ mimeType: block.mimeType, data: block.data }] : [],
      );

// What the owner wrote, less the notes and file contents Visor adds to a message.
const ownerText = (content: Content) => readSendMessage(textOf(content)).text;

const fingerprint = (texts: string[]) =>
  createHash('sha256').update(JSON.stringify(texts)).digest('hex');

type SentTurn = { owner: string; reply?: string };

/**
 * The messages that reached Antigravity's session, with what answered each: the calls to the turn
 * whose result says the prompt was sent. Visor's own context entries, turns another model
 * answered, and calls stopped before the prompt never reached it.
 */
const sentTurns = (messages: readonly Message[]) =>
  messages.flatMap((message, index): SentTurn[] => {
    if (message.role !== 'assistant') return [];

    return message.content.flatMap((block): SentTurn[] => {
      if (block.type !== 'toolCall' || block.name !== TOOL_NAMES.antigravity) return [];

      const at = messages.findIndex(
        (item, position) =>
          position > index && item.role === 'toolResult' && item.toolCallId === block.id,
      );

      const result = messages[at];

      if (result?.role !== 'toolResult' || !TurnDetailsSchema.safeParse(result.details).data?.sent)
        return [];

      const next = messages[at + 1];

      const reply =
        next?.role === 'assistant' && !result.isError
          ? next.content.flatMap((item) => (item.type === 'text' ? [item.text] : [])).join('\n')
          : '';

      return [{ owner: String(block.arguments.message ?? ''), ...(reply ? { reply } : {}) }];
    });
  });

/** What Antigravity should still know when its session is replaced: the turns it was sent. */
export const keptConversation = (messages: readonly Message[]) =>
  sentTurns(messages)
    .flatMap(({ owner, reply }) => [`Owner: ${owner}`, ...(reply ? [`Antigravity: ${reply}`] : [])])
    .join('\n\n')
    .slice(-KEPT_LIMIT);

const assistant = (model: Model<'antigravity-acp'>): AssistantMessage => ({
  role: 'assistant',
  content: [],
  api: model.api,
  provider: model.provider,
  model: model.id,
  usage: {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  },
  stopReason: 'stop',
  timestamp: Date.now(),
});

const fail = (model: Model<'antigravity-acp'>, errorMessage: string) => {
  const stream = createAssistantMessageEventStream();
  const error: AssistantMessage = { ...assistant(model), stopReason: 'error', errorMessage };

  stream.push({ type: 'error', reason: 'error', error });
  stream.end();

  return stream;
};

const answer = (model: Model<'antigravity-acp'>, text: string) => {
  const stream = createAssistantMessageEventStream();
  const message: AssistantMessage = { ...assistant(model), content: [{ type: 'text', text }] };

  stream.push({ type: 'start', partial: message });
  stream.push({ type: 'text_start', contentIndex: 0, partial: message });
  stream.push({ type: 'text_delta', contentIndex: 0, delta: text, partial: message });
  stream.push({ type: 'text_end', contentIndex: 0, content: text, partial: message });
  stream.push({ type: 'done', reason: 'stop', message });
  stream.end();

  return stream;
};

const callTurn = (model: Model<'antigravity-acp'>, args: TurnArguments) => {
  const stream = createAssistantMessageEventStream();

  const toolCall = {
    type: 'toolCall' as const,
    id: `antigravity-${crypto.randomUUID()}`,
    name: TOOL_NAMES.antigravity,
    arguments: args,
  };

  const message: AssistantMessage = {
    ...assistant(model),
    content: [toolCall],
    stopReason: 'toolUse',
  };

  stream.push({ type: 'start', partial: message });
  stream.push({ type: 'toolcall_start', contentIndex: 0, partial: message });
  stream.push({ type: 'toolcall_end', contentIndex: 0, toolCall, partial: message });
  stream.push({ type: 'done', reason: 'toolUse', message });
  stream.end();

  return stream;
};

/**
 * Antigravity is the agent, so a request from Pi isn't a prompt to send. The owner's new message
 * becomes a call to the turn tool, whose run is what talks to Antigravity, and the call's result
 * comes back as the reply. Pi's system prompt, tools and earlier turns never reach Google.
 */
export const relayRequest =
  (modelId: (model: Model<'antigravity-acp'>, options?: SimpleStreamOptions) => string) =>
  (
    model: Model<'antigravity-acp'>,
    { messages }: TranscriptContext,
    options?: SimpleStreamOptions,
  ): AssistantMessageEventStream => {
    const last = messages.at(-1);

    if (last?.role === 'toolResult' && last.toolName === TOOL_NAMES.antigravity)
      return last.isError ? fail(model, textOf(last.content)) : answer(model, textOf(last.content));

    if (!options?.sessionId || last?.role !== 'user')
      return fail(model, 'Antigravity only answers a message you send in its chat.');

    const message = ownerText(last.content);
    const images = imagesOf(last.content);
    const sent = sentTurns(messages.slice(0, -1)).map(({ owner }) => owner);

    return callTurn(model, {
      message,
      model: modelId(model, options),
      history: { before: fingerprint(sent), after: fingerprint([...sent, message]) },
      ...(images.length ? { images } : {}),
    });
  };
