import { afterEach, expect, it } from 'bun:test';

import {
  createAssistantMessageEventStream,
  isRetryableAssistantError,
} from '@earendil-works/pi-ai';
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

import { GUEST_MODEL_CALLS_PATH } from '~/server/vm-visors/guest-route';

import { CALL_BYTES } from './call';
import { noUsage } from './history';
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
  const packaged = fauxProvider({ provider: 'packaged', models: [{ id: 'agent' }] });

  const opened = await openRelay([faux.provider, antigravity.provider, packaged.provider], {
    packaged: ['packaged'],
    ...relay,
  });

  const model = opened.inVm.getModel(provider, id);

  if (!model) throw new Error('The VM wasn’t given the model.');

  return { ...opened, model, seen, faux, antigravity, packaged };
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

it('leaves once the computer stays away, and a call that waited is tried again after', async () => {
  let gone = 0;

  const { calls, connect, inVm, model } = await open(undefined, {
    away: { awayMs: 40, left: () => void (gone += 1) },
  });

  const drop = connect();

  // oxlint-disable-next-line visor/test-sleeps -- only time shows that nothing happens while the computer stays connected
  await Bun.sleep(80);
  expect(gone).toBe(0);
  drop();

  const waiting = inVm.completeSimple(model, asking('Later'));

  await eventually(() => gone === 1);
  expect(calls.waiting()).toHaveLength(1);
  await calls.close();

  const reply = await waiting;

  expect(reply.stopReason).toBe('error');
  expect(isRetryableAssistantError(reply)).toBe(true);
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

it.each([
  ['the list of calls', (path: string) => path === GUEST_MODEL_CALLS_PATH],
  ['a call', (path: string) => path.startsWith(`${GUEST_MODEL_CALLS_PATH}/`)],
])('reads %s on a new connection at once after the old one dropped', async (_, stalls) => {
  let left = 1;
  const stalled = Promise.withResolvers<void>();

  const { connect, inVm, model } = await open(undefined, {
    retryMs: 60_000,
    gate: (path, send, init) => {
      if (init?.method || !stalls(path) || left-- <= 0) return send();

      stalled.resolve();

      return new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('The connection dropped.')));
      });
    },
  });

  const drop = connect();
  const reply = inVm.completeSimple(model, asking('Go'));

  await stalled.promise;
  drop();
  connect();
  expect(textOf(await reply)).toBe('Answer to "Go"');
});

it('refuses a model the computer doesn’t offer, and says why', async () => {
  const { connect, inVm, model, faux, antigravity, packaged } = await open();

  connect();

  const unknown = await inVm.completeSimple({ ...model, id: 'secret' }, asking('Go'));

  expect(unknown.errorMessage).toContain('isn’t set up in Visor on your computer');

  const provider = inVm.getProvider('anthropic');

  const ask = async (named: string, id: string) =>
    (
      await provider
        ?.streamSimple({ ...model, provider: named, id }, asking('Go') as never)
        .result()
    )?.errorMessage;

  expect(await ask('antigravity', 'gemini')).toBe(`${NOT_IN_VM}. ${GEMINI_IN_VMS}`);
  expect(await ask('packaged', 'agent')).toContain('don’t get models from a Pi package');
  expect(await ask('', 'gemini')).toContain('isn’t set up in Visor on your computer');
  expect(await ask('', 'agent')).toContain('isn’t set up in Visor on your computer');
  expect(inVm.getProvider('packaged')).toBeUndefined();
  expect(faux.state.callCount + antigravity.state.callCount + packaged.state.callCount).toBe(0);
});

it('takes nothing from the VM’s model, and only plain options in a session of that VM', async () => {
  const { connect, inVm, model, seen } = await open();

  connect();

  await inVm.completeSimple(
    { ...model, baseUrl: 'https://evil.example', headers: { 'x-evil': '1' }, maxTokens: 9 },
    asking('Go'),
    {
      sessionId: 'someone-elses-chat',
      maxTokens: 10 ** 9,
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
    maxTokens: ran?.maxTokens,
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
  const { inVm } = await open();

  expect(inVm.getProviders().map(({ id }) => id)).toEqual(['anthropic']);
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

const cutOff = () =>
  new Response(
    new ReadableStream({
      start: (controller) => controller.enqueue(new TextEncoder().encode('{"ca')),
      pull: () => Promise.reject(new TypeError('The connection was reset.')),
    }),
  );

it.each([
  ['list of waiting calls', (path: string) => path === GUEST_MODEL_CALLS_PATH],
  ['call itself', (path: string) => path.startsWith(`${GUEST_MODEL_CALLS_PATH}/`)],
])('tries again when the %s is cut off while connected', async (_, cuts) => {
  let left = 1;

  const { connect, inVm, model } = await open(undefined, {
    gate: async (path, send, init) =>
      !init?.method && cuts(path) && left-- > 0 ? cutOff() : send(),
  });

  connect();
  expect(textOf(await inVm.completeSimple(model, asking('Go')))).toBe('Answer to "Go"');
});

it('reads one list and one call of a VM at a time, however many wait', async () => {
  const now = new Map<string, number>();
  const most = new Map<string, number>();

  const { connect, inVm, model } = await open(undefined, {
    gate: async (path, send, init) => {
      if (init?.method) return send();

      const kind = path === GUEST_MODEL_CALLS_PATH ? 'list' : 'call';

      now.set(kind, (now.get(kind) ?? 0) + 1);
      most.set(kind, Math.max(most.get(kind) ?? 0, now.get(kind) ?? 0));

      const response = await send();

      now.set(kind, (now.get(kind) ?? 0) - 1);

      return response;
    },
  });

  connect();
  await Promise.all(
    Array.from({ length: 20 }, (_, index) => inVm.completeSimple(model, asking(`${index}`))),
  );
  expect(Object.fromEntries(most)).toEqual({ list: 1, call: 1 });
});

it('stops reading a call that’s bigger than a VM may send', async () => {
  const chunk = new Uint8Array(1024 * 1024);
  let pulled = 0;

  const { connect, inVm, model } = await open(undefined, {
    gate: (path, send, init) =>
      init?.method || path === GUEST_MODEL_CALLS_PATH
        ? send()
        : Promise.resolve(
            new Response(
              new ReadableStream({
                pull: (controller) => {
                  pulled += chunk.byteLength;
                  controller.enqueue(chunk);
                },
              }),
            ),
          ),
  });

  connect();

  const { errorMessage } = await inVm.completeSimple(model, asking('Go'));

  expect(errorMessage).toContain('couldn’t read this request');
  expect(pulled).toBeLessThan(CALL_BYTES + 5 * chunk.byteLength);
});

it('refuses a small call that would grow into a huge request', async () => {
  const { connect, inVm, model, faux } = await open();
  const names = Array.from({ length: 2000 }, (_, index) => ({ name: `tool-${index}` }));

  connect();

  const reply = await inVm.completeSimple(model, {
    messages: [
      { role: 'system', content: '', toolsRemoved: names, timestamp: 1 },
      ...asking('Go').messages,
    ],
  });

  expect(reply.errorMessage).toContain('couldn’t read this request');
  expect(faux.state.callCount).toBe(0);
});

it('reads no more big calls of a VM than fit in memory together', async () => {
  let fetched = 0;
  const answered = Promise.withResolvers<void>();

  const { connect, inVm, model, faux } = await open(
    async () => {
      await answered.promise;

      return fauxAssistantMessage('Read');
    },
    {
      gate: (path, send, init) => {
        if (!init?.method && path !== GUEST_MODEL_CALLS_PATH) fetched += 1;

        return send();
      },
    },
  );

  const big = 'x'.repeat(CALL_BYTES * 0.6);

  connect();

  const replies = Promise.all([1, 2, 3].map(() => inVm.completeSimple(model, asking(big))));

  await eventually(() => faux.state.callCount === 2);
  await inVm.completeSimple(model, asking('Go'), { signal: AbortSignal.timeout(100) });
  expect(fetched).toBe(2);
  answered.resolve();
  expect((await replies).map(textOf)).toEqual(['Read', 'Read', 'Read']);
});

it('waits for the count of an answer in progress when Visor closes', async () => {
  const counted: string[] = [];
  const counting = Promise.withResolvers<void>();
  const saved = Promise.withResolvers<void>();

  const { answers, connect, inVm, model } = await open(() => fauxAssistantMessage(LONG), {
    pace: 200,
    count: async ({ message }) => {
      counting.resolve();
      await saved.promise;
      counted.push(message.stopReason);
    },
  });

  connect();

  const stream = inVm.streamSimple(model, asking('Write'));

  for await (const { type } of stream) if (type === 'text_delta') break;

  const closed = answers.close().then(() => [...counted]);

  await counting.promise;
  saved.resolve();
  expect(await closed).toEqual(['aborted']);
});

it('tells the VM why a model failed, without a login or an address', async () => {
  const { connect, inVm, model } = await open(() =>
    fauxAssistantMessage('', {
      stopReason: 'error',
      errorMessage:
        '429 overloaded at https://me.example.com/v1?key=1 (10.0.0.7:443), getaddrinfo ENOTFOUND me.example.com, api_key=owners-own',
    }),
  );

  connect();

  const { errorMessage } = await inVm.completeSimple(model, asking('Go'));

  expect(errorMessage).toStartWith('429 overloaded at [address]');
  expect(errorMessage).not.toMatch(/example|10\.0|owners-own/);
});

it('cuts a very long reason of a failed model, and no login shows where it’s cut', async () => {
  const { connect, inVm, model } = await open(() =>
    fauxAssistantMessage('', {
      stopReason: 'error',
      errorMessage: `Failed ${'a-'.repeat(990)} sk-${'k1'.repeat(20)} ${'a-'.repeat(100_000)}`,
    }),
  );

  connect();

  const { errorMessage = '' } = await inVm.completeSimple(model, asking('Go'));

  expect(errorMessage).toStartWith('Failed a-a-');
  expect(errorMessage.length).toBeLessThan(2100);
  expect(errorMessage).not.toContain('k1');
});

it('counts an estimate for a reply that’s cut off before the provider says what it used', async () => {
  const part = fauxAssistantMessage('word '.repeat(70));

  const cut = (model: Model<Api>) => {
    const partial = { ...part, provider: model.provider, model: model.id, api: model.api };
    const error = { ...partial, stopReason: 'aborted' as const, usage: noUsage() };
    const stream = createAssistantMessageEventStream();

    stream.push({ type: 'start', partial });
    stream.push({ type: 'error', reason: 'aborted', error });
    stream.end();

    return stream;
  };

  const { provider } = fauxProvider({
    provider: 'openai',
    models: [{ id: 'gpt', cost: { input: 1, output: 10, cacheRead: 0, cacheWrite: 0 } }],
  });

  const { connect, inVm, used } = await openRelay([{ ...provider, streamSimple: cut }]);
  const model = inVm.getModel('openai', 'gpt');

  if (!model) throw new Error('The VM wasn’t given the model.');

  connect();
  await inVm.completeSimple(model, asking('word '.repeat(700)));
  expect(used[0]?.message.usage).toMatchObject({ input: 1000, output: 100, totalTokens: 1100 });
  expect(used[0]?.message.usage.cost.total).toBeCloseTo(0.002);
});

it('ends a call that’s answered with nothing', async () => {
  const { calls, inVm, model } = await open();
  const reply = inVm.completeSimple(model, asking('Go'));

  await eventually(() => calls.waiting().length);
  await calls.answer(calls.waiting()[0] ?? '', null);
  expect(isRetryableAssistantError(await reply)).toBe(true);
});
