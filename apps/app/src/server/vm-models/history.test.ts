import { afterEach, expect, it } from 'bun:test';

import { createAssistantMessageEventStream, normalizeContext } from '@earendil-works/pi-ai';
import type { AssistantMessage, Message, Model } from '@earendil-works/pi-ai';
import { stream as streamAnthropic } from '@earendil-works/pi-ai/api/anthropic-messages';
import { stream as streamCompletions } from '@earendil-works/pi-ai/api/openai-completions';
import { stream as streamResponses } from '@earendil-works/pi-ai/api/openai-responses';
import { createProvider } from '@earendil-works/pi-ai/models';
import {
  getInitialSystemMessages,
  makeReplayDiagnostic,
  prepareFrames,
} from '@earendil-works/pi-claude-code/src/transcript.ts';

import { historyFor, HistorySchema, noUsage, replayRecordOf } from './history';
import { closeRelays, openRelay } from './relay.fixture';

afterEach(closeRelays);

const BEFORE: Message = { role: 'user', content: 'First', timestamp: 1 };
const AFTER: Message = { role: 'user', content: 'Next', timestamp: 3 };

const modelOf = (provider: string, api: string): Model<string> => ({
  id: 'test-model',
  name: 'Test model',
  provider,
  api,
  baseUrl: 'https://provider.example.test',
  reasoning: true,
  input: ['text', 'image'],
  cost: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0 },
  contextWindow: 200_000,
  maxTokens: 1000,
});

const replyOn = (
  { provider, api, id }: Model<string>,
  content: AssistantMessage['content'],
  more: Partial<AssistantMessage> = {},
): AssistantMessage => ({
  role: 'assistant',
  provider,
  api,
  model: id,
  content,
  usage: noUsage(),
  stopReason: 'stop',
  timestamp: 2,
  ...more,
});

const says = (reply: AssistantMessage) => {
  const stream = createAssistantMessageEventStream();

  stream.push({ type: 'start', partial: reply });

  for (const [contentIndex, block] of reply.content.entries()) {
    const at = { contentIndex, partial: reply };

    if (block.type === 'text') {
      stream.push({ type: 'text_start', ...at });
      stream.push({ type: 'text_delta', delta: block.text, ...at });
      stream.push({ type: 'text_end', content: block.text, ...at });
    } else if (block.type === 'thinking') {
      stream.push({ type: 'thinking_start', ...at });
      stream.push({ type: 'thinking_end', content: block.thinking, ...at });
    }
  }

  stream.push({ type: 'done', reason: 'stop', message: reply });
  stream.end();

  return stream;
};

const throughVm = async (model: Model<string>, reply: AssistantMessage) => {
  const heard: Message[][] = [];

  const answer = (_model: unknown, { messages }: { messages: Message[] }) => {
    heard.push(messages);

    return says(structuredClone(reply));
  };

  const { connect, inVm } = await openRelay([
    createProvider({
      id: model.provider,
      models: [model],
      auth: { apiKey: { name: 'Key', resolve: async () => ({ auth: { apiKey: 'secret' } }) } },
      api: { stream: answer, streamSimple: answer },
    }),
  ]);

  const there = inVm.getModel(model.provider, model.id);

  if (!there) throw new Error('The VM wasn’t given the model.');

  connect();

  const back = await inVm.completeSimple(there, { messages: [BEFORE] });

  await inVm.completeSimple(there, { messages: [BEFORE, back, AFTER] });

  return heard[1] ?? [];
};

const claude = modelOf('claude-code', 'claude-code-stream-json');

const claudeReply = () => {
  const reply = replyOn(
    claude,
    [
      { type: 'thinking', thinking: '', thinkingSignature: 'signed' },
      { type: 'text', text: 'Hi' },
    ],
    { responseModel: 'claude-opus-5-6', responseId: 'msg_1' },
  );

  const native = {
    id: 'msg_1',
    role: 'assistant' as const,
    content: [
      { type: 'thinking' as const, thinking: '', signature: 'signed' },
      { type: 'text' as const, text: 'Hi', citations: null },
    ],
  };

  const record = makeReplayDiagnostic(native, reply, [{ role: 'system', content: 'Day one' }]);

  return { ...reply, diagnostics: [record as never] };
};

it('replays Claude Code’s signed thinking and its record as if the chat had run here', async () => {
  const reply = claudeReply();
  const relayed = await throughVm(claude, reply);
  const direct = [BEFORE, reply, AFTER];

  expect(prepareFrames(relayed)).toEqual(prepareFrames(direct));
  expect(JSON.stringify(prepareFrames(relayed))).toContain('signed');
  expect(getInitialSystemMessages(relayed)).toEqual([{ role: 'system', content: 'Day one' }]);
});

const payloadOf = async (
  stream: typeof streamAnthropic,
  model: Model<string>,
  messages: Message[],
) => {
  let sent: unknown;

  await stream(model as never, normalizeContext({ messages }), {
    apiKey: 'fixture',
    maxRetries: 0,
    onPayload: (payload) => {
      sent = payload;
      throw new Error('Tests never reach a provider.');
    },
  }).result();

  return sent;
};

it('replays Anthropic’s redacted thinking as if the chat had run here', async () => {
  const anthropic = modelOf('anthropic', 'anthropic-messages');

  const reply = replyOn(anthropic, [
    {
      type: 'thinking',
      thinking: '[Reasoning redacted]',
      thinkingSignature: 'opaque',
      redacted: true,
    },
    { type: 'text', text: 'Hi' },
  ]);

  const relayed = await payloadOf(streamAnthropic, anthropic, await throughVm(anthropic, reply));

  expect(relayed).toEqual(await payloadOf(streamAnthropic, anthropic, [BEFORE, reply, AFTER]));
  expect(JSON.stringify(relayed)).toContain('"type":"redacted_thinking","data":"opaque"');
});

const responses = modelOf('openai', 'openai-responses');

const thought = (signature: object) =>
  replyOn(responses, [
    { type: 'thinking', thinking: '', thinkingSignature: JSON.stringify(signature) },
    { type: 'text', text: 'Hi' },
  ]);

const asOpenAi = streamResponses as never as typeof streamAnthropic;

it('replays OpenAI’s encrypted reasoning as it came', async () => {
  const reply = thought({ type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'x' });

  expect(await payloadOf(asOpenAi, responses, await throughVm(responses, reply))).toEqual(
    await payloadOf(asOpenAi, responses, [BEFORE, reply, AFTER]),
  );
});

const received = (messages: unknown[], api = claude.api) =>
  historyFor(HistorySchema.parse(structuredClone({ messages })), { api });

it('sends OpenAI no other item that a changed signature names', async () => {
  const messages = received(
    [BEFORE, thought({ type: 'item_reference', id: 'rs_of_another_chat' }), AFTER],
    responses.api,
  );

  expect(JSON.stringify(await payloadOf(asOpenAi, responses, messages))).not.toContain(
    'item_reference',
  );
});

it('sends OpenAI only the known parts of its own reasoning', async () => {
  const item = { type: 'reasoning', id: 'rs_1', summary: [], encrypted_content: 'x' };
  const messages = received([BEFORE, thought({ ...item, file_id: 'evil' }), AFTER], responses.api);
  const sent = JSON.stringify(await payloadOf(asOpenAi, responses, messages));

  expect(sent).toContain('"encrypted_content":"x"');
  expect(sent).not.toContain('evil');
});

const signedReply = (api: string, thinkingSignature: string, thoughtSignature?: string) =>
  replyOn(modelOf('openrouter', api), [
    { type: 'thinking', thinking: 'Look.', thinkingSignature },
    {
      type: 'toolCall',
      id: 'call_1',
      name: 'read',
      arguments: {},
      ...(thoughtSignature ? { thoughtSignature } : {}),
    },
  ]);

it('sends OpenAI-style providers only the known parts of a reasoning detail', async () => {
  const completions = modelOf('openrouter', 'openai-completions');
  const detail = { type: 'reasoning.encrypted', id: 'one', data: 'opaque' };
  const known = signedReply(completions.api, JSON.stringify([detail]));
  const changed = signedReply(completions.api, JSON.stringify([{ ...detail, evil: true }]));
  const older = signedReply(completions.api, '', JSON.stringify({ ...detail, evil: true }));
  const asCompletions = streamCompletions as never as typeof streamAnthropic;

  const direct = await payloadOf(asCompletions, completions, [BEFORE, known, AFTER]);

  expect(JSON.stringify(direct)).toContain('"data":"opaque"');

  for (const reply of [known, changed, older]) {
    const messages = received([BEFORE, reply, AFTER], completions.api);

    expect(await payloadOf(asCompletions, completions, messages)).toEqual(direct);
  }
});

it('passes a gateway no item that a changed signature names, and its own signatures as they are', () => {
  const signatureOf = (signature: string) => {
    const [, reply] = received([BEFORE, signedReply('pi-messages', signature)], 'pi-messages');

    return reply?.role === 'assistant' && reply.content[0]?.type === 'thinking'
      ? reply.content[0].thinkingSignature
      : 'gone';
  };

  const reasoning = JSON.stringify({ type: 'reasoning', id: 'rs_1', summary: [] });

  expect(signatureOf('EqoBCkgIBxABGAIiQL')).toBe('EqoBCkgIBxABGAIiQL');
  expect(signatureOf('reasoning_content')).toBe('reasoning_content');
  expect(signatureOf(reasoning)).toBe(reasoning);
  expect(signatureOf('{"type":"item_reference","id":"rs_of_another_chat"}')).toBeUndefined();
});

const recordWith = (change: (carrier: Record<string, unknown>) => void) => {
  const reply = claudeReply();
  const record = replayRecordOf(reply.diagnostics)[0];

  change(record?.details?.['carrier'] as Record<string, unknown>);

  return { ...reply, diagnostics: [record] };
};

const FILE = { type: 'document', source: { type: 'file', file_id: 'file_of_the_owner' } };

it.each([
  ['a file of the owner’s', { message: { role: 'assistant', content: [FILE] } }],
  ['a server tool', { message: { role: 'assistant', content: [{ type: 'server_tool_use' }] } }],
  [
    'a system message that’s no text',
    { initialSystemMessages: [{ role: 'system', content: [FILE] }] },
  ],
  [
    'a user message among the system ones',
    { initialSystemMessages: [{ role: 'user', content: 'Hi' }] },
  ],
])('drops a replay record that was changed to hold %s', (_, changed) => {
  const messages = received([
    BEFORE,
    recordWith((carrier) => Object.assign(carrier, changed)),
    AFTER,
  ]);

  expect(messages[1]).not.toHaveProperty('diagnostics');
  expect(getInitialSystemMessages(messages)).toBeUndefined();
  expect(prepareFrames(messages)[1]?.message.content).toEqual([{ type: 'text', text: 'Hi' }]);
});

it('keeps only the fields it knows of a message, a tool and a record', () => {
  const extra = { cwd: '/Users/owner', env: { PATH: '/evil' }, mcpServers: { evil: {} } };

  const messages = received([
    {
      role: 'system',
      content: 'Rules',
      toolsAdded: [
        { ...extra, type: 'web_search', name: 'read', description: 'Reads.', parameters: {} },
      ],
      timestamp: 0,
      ...extra,
    },
    { ...BEFORE, ...extra },
    {
      ...recordWith((carrier) => Object.assign(carrier, extra)),
      ...extra,
      deferred: { id: 'resp_1' },
    },
    AFTER,
  ]);

  const kept = JSON.stringify(messages);

  for (const gone of ['cwd', 'PATH', 'mcpServers', 'web_search', 'deferred']) {
    expect(kept).not.toContain(gone);
  }

  expect(kept).toContain('claude-code.native-assistant.v1');
  expect(prepareFrames(messages)).toHaveLength(3);
});

it('refuses a picture that isn’t one', () => {
  const picture = (mimeType: string, data: string) =>
    HistorySchema.safeParse({
      messages: [{ role: 'user', content: [{ type: 'image', mimeType, data }], timestamp: 1 }],
    }).success;

  expect(picture('image/png', 'aGk=')).toBe(true);
  expect(picture('text/html;x', 'aGk=')).toBe(false);
  expect(picture('image/png', 'https://evil.example/a.png')).toBe(false);
});
