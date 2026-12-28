import { afterEach, expect, it } from 'bun:test';

import { isRetryableAssistantError } from '@earendil-works/pi-ai';
import type { Api, AssistantMessageEvent, Model, SimpleStreamOptions } from '@earendil-works/pi-ai';
import { googleGenerativeAIApi } from '@earendil-works/pi-ai/api/google-generative-ai.lazy';
import { createProvider } from '@earendil-works/pi-ai/models';
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxText,
  fauxThinking,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux';
import type { FauxResponseFactory } from '@earendil-works/pi-ai/providers/faux';
import { googleProvider } from '@earendil-works/pi-ai/providers/google';
import { GEMINI_IN_VMS, NOT_IN_VM } from '@visor/shared/vms/vm-models';
import { eventually } from '@visor/testing/eventually.fixture';

import { closeRelays, openRelay, VM } from './relay.fixture';

afterEach(closeRelays);

const asking = (content: string) => ({
  messages: [{ role: 'user' as const, content, timestamp: 1 }],
});

type Seen = { model: Model<Api>; options: SimpleStreamOptions | undefined };

const LONG = 'word '.repeat(2000).trim();

const open = async (
  respond: FauxResponseFactory = (context) =>
    fauxAssistantMessage(`Answer to ${JSON.stringify(context.messages.at(-1)?.content)}`),
  options: Parameters<typeof openRelay>[1] & { provider?: string; id?: string; pace?: number } = {},
) => {
  const { provider = 'anthropic', id = 'opus', pace, ...relay } = options;
  const seen: Seen[] = [];

  const faux = fauxProvider({
    provider,
    models: [{ id, reasoning: true }],
    ...(pace ? { tokensPerSecond: pace } : {}),
  });

  faux.setResponses(
    Array.from({ length: 20 }, (): FauxResponseFactory => (context, given, state, model) => {
      seen.push({ model, options: given });

      return respond(context, given, state, model);
    }),
  );

  const antigravity = fauxProvider({ provider: 'antigravity', models: [{ id: 'gemini' }] });
  const opened = await openRelay([faux.provider, antigravity.provider], relay);
  const model = opened.inVm.getModel(provider, id);

  if (!model) throw new Error('The VM wasn’t given the model.');

  return { ...opened, model, seen, faux, antigravity };
};

const textOf = ({ content }: { content: readonly { type: string }[] }) =>
  content.flatMap((block) => ('text' in block ? [block.text] : [])).join('');

it('streams thinking, text and a tool call as they come, from a model the VM has no login for', async () => {
  const { connect, inVm, model, used, antigravity } = await open(() =>
    fauxAssistantMessage(
      [fauxThinking('Look first.'), fauxText('Listing.'), fauxToolCall('bash', { command: 'ls' })],
      { stopReason: 'toolUse' },
    ),
  );

  connect();

  const events: AssistantMessageEvent[] = [];
  const stream = inVm.streamSimple(model, asking('Go'), { reasoning: 'high' });

  for await (const event of stream) events.push(event);

  const reply = await stream.result();

  expect(new Set(events.map(({ type }) => type))).toEqual(
    new Set([
      'start',
      ...['thinking', 'text', 'toolcall'].flatMap((kind) =>
        ['start', 'delta', 'end'].map((part) => `${kind}_${part}`),
      ),
      'done',
    ]) as never,
  );
  expect(reply).toMatchObject({
    stopReason: 'toolUse',
    provider: 'anthropic',
    model: 'opus',
    content: [
      { type: 'thinking', thinking: 'Look first.' },
      { type: 'text', text: 'Listing.' },
      { type: 'toolCall', name: 'bash', arguments: { command: 'ls' } },
    ],
  });
  expect(used).toMatchObject([{ vm: VM, provider: 'anthropic', model: 'opus' }]);
  expect(used[0]?.message.usage).toEqual(reply.usage);
  expect(inVm.getProvider('antigravity')).toBeUndefined();
  expect(antigravity.state.callCount).toBe(0);
});

it('keeps calls made at once apart', async () => {
  const { connect, inVm, model, used } = await open();

  connect();

  const replies = await Promise.all(
    ['one', 'two', 'three'].map((text) => inVm.completeSimple(model, asking(text))),
  );

  expect(replies.map(textOf)).toEqual(['Answer to "one"', 'Answer to "two"', 'Answer to "three"']);
  expect(used).toHaveLength(3);
});

it('stops the model on the computer when the chat is stopped, and still counts what it used', async () => {
  const { connect, inVm, model, seen, used } = await open(() => fauxAssistantMessage(LONG), {
    pace: 200,
  });

  connect();

  const stop = new AbortController();
  const stream = inVm.streamSimple(model, asking('Write'), { signal: stop.signal });

  for await (const { type } of stream) if (type === 'text_delta') stop.abort();

  expect((await stream.result()).stopReason).toBe('aborted');
  await eventually(() => seen[0]?.options?.signal?.aborted);
  await eventually(() => used.length);
  expect(used).toMatchObject([{ message: { stopReason: 'aborted' } }]);
});

it('waits while the computer is away, and carries on by itself when it’s back', async () => {
  const { calls, connect, inVm, model, faux } = await open();
  const reply = inVm.completeSimple(model, asking('Later'));

  await eventually(() => calls.waiting().length);
  expect(faux.state.callCount).toBe(0);
  connect()();
  connect();
  expect(textOf(await reply)).toBe('Answer to "Later"');
  expect(calls.waiting()).toEqual([]);
});

it('gives up on a computer that stays away, with a reason that isn’t tried again', async () => {
  const { inVm, model } = await open(undefined, { waitMs: 20 });
  const reply = await inVm.completeSimple(model, asking('Later'));

  expect(reply).toMatchObject({
    stopReason: 'error',
    errorMessage: expect.stringContaining('didn’t answer for 30 minutes'),
  });
  expect(isRetryableAssistantError(reply)).toBe(false);
});

it('ends a call that’s cut halfway as a dropped connection, and stops the model', async () => {
  const { connect, inVm, model, seen } = await open(() => fauxAssistantMessage(LONG), {
    pace: 200,
  });

  const cut = connect();
  const stream = inVm.streamSimple(model, asking('Write'));

  for await (const { type } of stream) if (type === 'text_delta') cut();

  const reply = await stream.result();

  expect(reply.stopReason).toBe('error');
  expect(isRetryableAssistantError(reply)).toBe(true);
  await eventually(() => seen[0]?.options?.signal?.aborted);
});

it('refuses a model the computer doesn’t offer, and says why for Antigravity', async () => {
  const { connect, inVm, model, faux, antigravity } = await open();

  connect();

  const unknown = await inVm.completeSimple({ ...model, id: 'secret' }, asking('Go'));

  expect(unknown.errorMessage).toContain('isn’t set up in Visor on your computer');

  const provider = inVm.getProvider('anthropic');

  const refused = await provider
    ?.streamSimple({ ...model, provider: 'antigravity', id: 'gemini' }, asking('Go') as never)
    .result();

  expect(refused?.errorMessage).toBe(`${NOT_IN_VM}. ${GEMINI_IN_VMS}`);
  expect(faux.state.callCount + antigravity.state.callCount).toBe(0);
});

it('takes nothing from the VM’s model, and only plain options in a session of that VM', async () => {
  const { connect, inVm, model, seen } = await open();

  connect();

  await inVm.completeSimple(
    { ...model, baseUrl: 'https://evil.example', headers: { 'x-evil': '1' }, maxTokens: 9 },
    asking('Go'),
    {
      sessionId: 'someone-elses-chat',
      temperature: 0.5,
      reasoning: 'low',
      headers: { authorization: 'Bearer mine' },
      metadata: { user_id: 'mine' },
      transport: 'websocket',
      samplingParams: { service_tier: 'priority' },
    },
  );

  const [{ model: ran, options } = {}] = seen;
  const { signal: _signal, ...plain } = options ?? {};

  expect(ran?.baseUrl).not.toContain('evil');
  expect(ran?.headers).toBeUndefined();
  expect(ran?.maxTokens).not.toBe(9);
  expect(plain).toEqual({
    temperature: 0.5,
    reasoning: 'low',
    sessionId: expect.stringMatching(/^vm-[\da-f]{12}-someone-elses-chat$/),
  });
});

it('keeps the sessions of two VMs apart, whatever they call them', async () => {
  const sessions = await Promise.all(
    [VM, '/work/other'].map(async (vm) => {
      const { connect, inVm, model, seen } = await open(undefined, { vm });

      connect();
      await inVm.completeSimple(model, asking('Go'), { sessionId: 'same' });

      return seen[0]?.options?.sessionId;
    }),
  );

  expect(new Set(sessions).size).toBe(2);
});

it('signs a Gemini call in with the owner’s API key on the computer, and never shows it', async () => {
  const asked: (string | null)[] = [];

  using google = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: (request) => {
      asked.push(request.headers.get('x-goog-api-key'));

      const reply = {
        candidates: [{ content: { parts: [{ text: 'Hi' }] }, finishReason: 'STOP' }],
        usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 1, totalTokenCount: 4 },
      };

      return new Response(`data: ${JSON.stringify(reply)}\n\n`, {
        headers: { 'content-type': 'text/event-stream' },
      });
    },
  });

  const [gemini] = googleProvider().getModels();

  if (!gemini) throw new Error('Pi has no Gemini model.');

  const { connect, inVm, used, givenText } = await openRelay([
    createProvider({
      id: 'google',
      name: 'Google',
      models: [{ ...gemini, baseUrl: google.url.origin }],
      auth: {
        apiKey: { name: 'Key', resolve: async () => ({ auth: { apiKey: 'owner-key' } }) },
      },
      api: googleGenerativeAIApi(),
    }),
  ]);

  const model = inVm.getModel('google', gemini.id);

  if (!model) throw new Error('The VM wasn’t given Gemini.');

  connect();
  expect(textOf(await inVm.completeSimple(model, asking('Go')))).toBe('Hi');
  expect(asked).toEqual(['owner-key']);
  expect(used).toMatchObject([{ provider: 'google', message: { usage: { totalTokens: 4 } } }]);
  expect(await givenText()).not.toMatch(/owner-key|127\.0\.0\.1/);
});

it('refuses a session name that isn’t one', async () => {
  const { connect, inVm, model, faux } = await open();

  connect();

  const reply = await inVm.completeSimple(model, asking('Go'), { sessionId: '../other' });

  expect(reply.errorMessage).toContain('couldn’t read this request');
  expect(faux.state.callCount).toBe(0);
});

it.each([
  [true, { service_tier: 'priority' }],
  [false, undefined],
])('passes fast mode on through the listener: %s', async (fast, payload) => {
  const { connect, inVm, model, seen } = await open(undefined, {
    provider: 'openai',
    id: 'gpt-6-sol',
    about: { fast },
  });

  connect();
  await inVm.completeSimple(model, asking('Go'));
  expect(await seen[0]?.options?.onPayload?.({}, model)).toEqual(payload);
});

it('gives the VM no address and no header of a model', async () => {
  const { given, inVm } = await open();

  expect((await given.providers()).map(({ id }) => id)).toEqual(['anthropic']);
  expect(inVm.getModels().map(({ baseUrl, headers }) => [baseUrl, headers])).toEqual([
    ['visor://your-computer', undefined],
  ]);
});

it('lets nobody else in the VM use its listener', async () => {
  const { calls } = await open();
  const { proxyUrl } = calls.begin({ fast: false });

  for (const [path, token] of [
    [proxyUrl, 'guess'],
    [new URL('/other', proxyUrl).href, calls.begin({ fast: false }).authToken],
  ]) {
    const response = await fetch(`${path}/api/stream`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: '{}',
    });

    expect(response.status).toBe(401);
  }

  expect(calls.waiting()).toEqual([]);
});
