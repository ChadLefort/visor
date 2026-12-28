import { afterEach, describe, expect, test } from 'bun:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { TranscriptContext } from '@earendil-works/pi-ai';
import { fauxAssistantMessage, fauxToolCall } from '@earendil-works/pi-ai/providers/faux';
import { MemoryStorage } from '@earendil-works/pi-durable/storage/memory';
import { VOICE_PE_RING_DEFAULT } from '@visor/shared/integrations/home-assistant';
import { eventually } from '@visor/testing/eventually.fixture';

import { bearerMatches, hashKey } from '~/server/auth/key-hash';
import { createMemorySecretRows } from '~/server/database/secret-rows';
import { createFixtureModels, openFixtureApplication } from '~/server/runtime/application.fixture';
import { loadConfig } from '~/server/runtime/config.fixture';
import { speakable } from '~/server/speech/speakable';

import { createVoiceKey, parseHomeAssistantUpdate } from './config';

const HOME = { url: 'http://homeassistant.local:8123', token: 'h'.repeat(40) };
const LAN = { url: 'https://visor.local:3141', fingerprint: Array(32).fill('AB').join(':') };
const cleanup: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) await close();
});

const fakeHome = () => {
  const calls: { path: string; method: string; body?: unknown; auth: string | null }[] = [];

  const kitchen = {
    entity_id: 'light.kitchen',
    state: 'off',
    attributes: { friendly_name: 'Kitchen lights' },
    last_changed: '2026-11-26T17:46:00+00:00',
  };

  const hallway = {
    entity_id: 'climate.hallway',
    state: 'heat',
    attributes: { friendly_name: 'Hallway', current_temperature: 70, temperature: 72 },
  };

  const front = {
    entity_id: 'lock.front',
    state: 'locked',
    attributes: { friendly_name: 'Front door' },
  };

  const homeFetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(
      typeof input === 'string' ? input : input instanceof URL ? input.href : input.url,
    );

    const headers = new Headers(init?.headers);
    const body: unknown = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;

    calls.push({
      path: url.pathname,
      method: init?.method ?? 'GET',
      body,
      auth: headers.get('authorization'),
    });

    if (url.pathname === '/api/config') {
      return Response.json({
        location_name: 'Home',
        version: '2026.9.4',
        time_zone: 'America/Chicago',
        language: 'en',
        unit_system: { temperature: '°F' },
      });
    }

    if (url.pathname === '/api/states') return Response.json([kitchen, hallway, front]);

    if (url.pathname === '/api/states/light.kitchen') return Response.json(kitchen);

    if (url.pathname === '/api/services') {
      return Response.json([
        {
          domain: 'light',
          services: { turn_on: { description: 'Turn on', fields: { brightness: {} } } },
        },
      ]);
    }

    if (url.pathname === '/api/services/light/turn_on') {
      kitchen.state = 'on';

      return Response.json([kitchen]);
    }

    if (url.pathname === '/api/services/lock/unlock') {
      front.state = 'unlocked';

      return Response.json([front]);
    }

    return new Response('Not found', { status: 404 });
  }) as typeof fetch;

  return { fetch: homeFetch, calls };
};

const textOf = (message: TranscriptContext['messages'][number]) =>
  typeof message.content === 'string'
    ? message.content
    : message.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('');

const LOAD = fauxToolCall('tool_search', { query: 'home assistant' });

const CHECKS: Parameters<typeof fauxToolCall>[] = [
  ['home_assistant', { action: 'list' }],
  ['tool_search', { query: 'home assistant' }],
  ['home_assistant', { action: 'list', query: 'lights kitchen' }],
  ['home_assistant', { action: 'list', domain: 'climate' }],
  ['home_assistant', { action: 'get_state', entity_id: 'light.kitchen' }],
  ['home_assistant', { action: 'list_services', domain: 'light' }],
  ['home_assistant', { action: 'call_service', domain: 'Shell_Command', service: 'Run' }],
  ['home_assistant', { action: 'get_state', entity_id: 'light.kitchen', query: 'x' }],
  ['home_assistant', { action: 'list_services' }],
  ['home_assistant', { action: 'get_state', entity_id: ['light.kitchen'] }],
];

type Result = { tool: string; text: string; error: boolean };

// Loading a tool adds a system message after its result, so the last turn is the one before it.
const checkStep = (transcript: TranscriptContext, results: Result[]) => {
  const last = transcript.messages.findLast((message) => message.role !== 'system');

  if (last?.role === 'toolResult') {
    results.push({ tool: last.toolName, text: textOf(last), error: last.isError });
  }

  const step =
    CHECKS[transcript.messages.filter((message) => message.role === 'toolResult').length];

  return step
    ? fauxAssistantMessage(fauxToolCall(...step), { stopReason: 'toolUse' })
    : fauxAssistantMessage('All checked.');
};

const openHomeApp = async (secrets: Record<string, unknown> = { 'home-assistant': HOME }) => {
  const root = await mkdtemp(join(tmpdir(), 'visor-home-'));
  const { options, faux } = createFixtureModels();
  const home = fakeHome();
  const prompts: string[] = [];
  const results: Result[] = [];

  faux.setResponses(
    Array.from({ length: 20 }, () => (transcript: TranscriptContext) => {
      const last = transcript.messages.findLast((message) => message.role !== 'system');

      prompts.push(
        JSON.stringify(transcript.messages.filter((message) => message.role === 'system')),
      );

      const asked = transcript.messages.find((message) => message.role === 'user');

      if (asked && textOf(asked).includes('Check the house')) return checkStep(transcript, results);

      if (last?.role === 'toolResult' && last.toolName === 'tool_search') {
        return fauxAssistantMessage(
          fauxToolCall('home_assistant', {
            action: 'call_service',
            domain: 'light',
            service: 'turn_on',
            entity_id: 'light.kitchen',
          }),
          { stopReason: 'toolUse' },
        );
      }

      if (last?.role === 'toolResult' && textOf(last).includes('reaches Front door')) {
        return fauxAssistantMessage('Unlock the front door?');
      }

      if (last?.role === 'toolResult') {
        return fauxAssistantMessage('**Done.** The kitchen lights are on 💡');
      }

      if (last?.role === 'user' && textOf(last).includes('kitchen')) {
        return fauxAssistantMessage(LOAD, { stopReason: 'toolUse' });
      }

      if (last?.role === 'user' && /front door|^yes/i.test(textOf(last))) {
        return fauxAssistantMessage(
          fauxToolCall('home_assistant', {
            action: 'call_service',
            domain: 'lock',
            service: 'unlock',
            entity_id: 'lock.front',
          }),
          { stopReason: 'toolUse' },
        );
      }

      if (last?.role === 'user' && textOf(last).includes('imparting')) {
        return fauxAssistantMessage('What do you mean by “the imparting”?');
      }

      return fauxAssistantMessage('- It is 68 degrees inside.\n- See [the dashboard](http://x).');
    }),
  );

  const config = {
    ...loadConfig({}),
    jiraProjects: { PROJ: [root] },
    database: join(root, 'state.sqlite'),
  };

  const app = await openFixtureApplication({
    config,
    storage: new MemoryStorage(),
    modelOptions: options,
    secrets: createMemorySecretRows(secrets),
    homeAssistantFetch: home.fetch,
    lanAddress: () => LAN,
  });

  cleanup.push(async () => {
    await app.close();
    await rm(root, { recursive: true, force: true });
  });

  return { app, home, prompts, results };
};

const voice = async (
  app: Awaited<ReturnType<typeof openHomeApp>>['app'],
  authorization: string,
  input: unknown,
) => (await app.homeAssistant.voiceFor(authorization))?.(input);

const keyOf = (setupCode: string) =>
  (JSON.parse(Buffer.from(setupCode, 'base64url').toString()) as { key: string }).key;

describe('home assistant config', () => {
  test('voice replies read aloud: no markup, code, links or emoji, and kept short', () => {
    expect(speakable('## Lights\n- **Kitchen** is `on` ✅\n- Porch: [off](http://x)')).toBe(
      'Lights. Kitchen is on. Porch: off.',
    );
    expect(speakable('Run this:\n```sh\nreboot\n```\nThen wait.')).toBe('Run this: Then wait.');
    expect(speakable('One more sentence. '.repeat(60))).toEndWith('The rest is in the chat.');
  });

  test('refuses an update it cannot use, and keeps voice keys as hashes', () => {
    expect(() => parseHomeAssistantUpdate({ url: 'ftp://ha', token: 'x' })).toThrow(
      'long-lived access token',
    );

    const { key, hash } = createVoiceKey();

    expect(key).toStartWith('vsv_');
    expect(bearerMatches(`Bearer ${key}`, hash)).toBe(true);
    expect(bearerMatches('Bearer pdv_saved-key', hashKey('pdv_saved-key'))).toBe(true);
    expect(bearerMatches(`Bearer ${key}x`, hash)).toBe(false);
    expect(hash).not.toContain(key);
  });
});

describe('home assistant connection', () => {
  test('Connectors shows the connection without the token and pairs voice with a setup code', async () => {
    const { app } = await openHomeApp();
    const settings = await app.homeAssistant.settings();

    expect(settings).toEqual({
      url: HOME.url,
      fast: false,
      tokenSet: true,
      voiceKeySet: false,
      voicePe: VOICE_PE_RING_DEFAULT,
      status: { connected: true, location: 'Home', version: '2026.9.4' },
      address: LAN.url,
      connection: { state: 'on', text: 'Connected to Home', account: 'Home' },
      facts: ['Voice is off', 'Version 2026.9.4'],
    });
    expect(JSON.stringify(settings)).not.toContain(HOME.token);
    expect((await app.dashboard()).homeAssistant?.location).toBe('Home');

    const { setupCode } = await app.homeAssistant.createVoiceSetup();
    const key = keyOf(setupCode);

    expect(JSON.parse(Buffer.from(setupCode, 'base64url').toString())).toEqual({
      ...LAN,
      key,
    });
    expect(await voice(app, 'Bearer vsv_wrong', { check: true })).toBeUndefined();
    expect(await voice(app, `Bearer ${key}`, { check: true })).toEqual({
      ready: true,
    });
    expect((await app.homeAssistant.settings()).voiceKeySet).toBe(true);

    await app.homeAssistant.removeVoiceKey();

    expect(await voice(app, `Bearer ${key}`, { check: true })).toBeUndefined();
  });
});

describe('home assistant chats', () => {
  test("each day's voice requests share one chat that knows it's spoken and can run the home", async () => {
    const { app, home, prompts } = await openHomeApp();
    const key = keyOf((await app.homeAssistant.createVoiceSetup()).setupCode);

    expect(await voice(app, `Bearer ${key}`, { text: 'Turn on the kitchen lights' })).toEqual({
      speech: 'Done. The kitchen lights are on.',
      listen: false,
    });
    expect(home.calls.find((call) => call.method === 'POST')).toEqual({
      path: '/api/services/light/turn_on',
      method: 'POST',
      body: { entity_id: 'light.kitchen' },
      auth: `Bearer ${HOME.token}`,
    });
    expect(prompts[0]).toContain('replies may be read aloud');
    expect(prompts[0]).toContain('until the owner says yes');

    expect(await voice(app, `Bearer ${key}`, { text: 'How warm is it?' })).toEqual({
      speech: 'It is 68 degrees inside. See the dashboard.',
      listen: false,
    });

    expect(await voice(app, `Bearer ${key}`, { text: 'How tall is the imparting?' })).toEqual({
      speech: 'What do you mean by “the imparting”?',
      listen: true,
    });

    const chats = (await app.dashboard()).chats ?? [];

    expect(chats).toHaveLength(1);
    expect(chats[0]?.summary).toStartWith('Home Assistant, ');
    expect(
      (await app.conversations.snapshot(chats[0]?.key ?? '')).messages.filter(
        (message) => message.role === 'user',
      ),
    ).toHaveLength(3);
  });

  test('a spoken request opens a lock only after the owner says yes', async () => {
    const { app, home } = await openHomeApp();
    const key = keyOf((await app.homeAssistant.createVoiceSetup()).setupCode);
    const unlocked = () => home.calls.filter(({ path }) => path === '/api/services/lock/unlock');

    expect(await voice(app, `Bearer ${key}`, { text: 'Unlock the front door' })).toEqual({
      speech: 'Unlock the front door?',
      listen: true,
    });
    expect(unlocked()).toEqual([]);

    await voice(app, `Bearer ${key}`, { text: 'Yes' });

    expect(unlocked()).toHaveLength(1);
  });

  test("the owner's own voice requests, like the iPhone's, join the day's chat without a key", async () => {
    const { app } = await openHomeApp();

    expect(await app.homeAssistant.ask({ text: 'How warm is it?' })).toEqual({
      speech: 'It is 68 degrees inside. See the dashboard.',
      listen: false,
    });
    expect(await app.homeAssistant.ask({ check: true })).toBeUndefined();

    const chats = (await app.dashboard()).chats ?? [];

    expect(chats).toHaveLength(1);
    expect(await app.homeAssistant.spokenChats()).toEqual(new Set(chats.map(({ key }) => key)));
  });

  test('a satellite-heard request quiets the day chat on the phone, a typed one does not', async () => {
    const { app } = await openHomeApp();
    const key = keyOf((await app.homeAssistant.createVoiceSetup()).setupCode);

    await voice(app, `Bearer ${key}`, { text: 'How warm is it?', spoken: true });

    const chats = (await app.dashboard()).chats ?? [];

    expect(chats).toHaveLength(1);
    expect(await app.homeAssistant.spokenChats()).toEqual(new Set(chats.map(({ key }) => key)));

    await voice(app, `Bearer ${key}`, { text: 'How warm is it?' });

    expect(await app.homeAssistant.spokenChats()).toEqual(new Set());
  });

  test("two of the day's first requests at once share one chat", async () => {
    const { app } = await openHomeApp();
    const key = keyOf((await app.homeAssistant.createVoiceSetup()).setupCode);

    await Promise.all([
      voice(app, `Bearer ${key}`, { text: 'How warm is it?' }),
      voice(app, `Bearer ${key}`, { text: 'Is it raining?' }),
    ]);

    expect((await app.dashboard()).chats).toHaveLength(1);
  });

  test('the home tool waits for tool_search, then each action works and takes only its fields', async () => {
    const { app, home, results } = await openHomeApp();

    await app.chats.createChat({ content: 'Check the house.', images: [], mode: 'folder' });

    await eventually(() => results.length === CHECKS.length);

    expect(results.map(({ tool, error }) => [tool, error])).toEqual([
      ['home_assistant', true],
      ['tool_search', false],
      ['home_assistant', false],
      ['home_assistant', false],
      ['home_assistant', false],
      ['home_assistant', false],
      ['home_assistant', true],
      ['home_assistant', true],
      ['home_assistant', true],
      ['home_assistant', true],
    ]);

    const [, loaded, entities, climate, state, services, blocked, extra, missing, many] = results;

    expect(loaded?.text).toContain('home_assistant');
    expect(entities?.text).toBe('Kitchen lights: off [light.kitchen]');
    expect(climate?.text).toBe('Hallway: heat, 70 °F now, set to 72 °F [climate.hallway]');
    expect(state?.text).toMatch(
      /^Kitchen lights: off \[light\.kitchen\]\nLast changed Thu, Nov 26\D+11:46\sAM\nTemperatures are in °F\.\n/,
    );
    expect(services?.text).toBe('light.turn_on: Turn on\n  fields: brightness');
    expect(blocked?.text).toContain("doesn't call shell_command services");
    expect(extra?.text).toContain("get_state doesn't take `query`");
    expect(missing?.text).toContain('list_services needs `domain`');
    expect(many?.text).toContain('get_state reads one `entity_id`');
    expect(home.calls.filter((call) => call.path === '/api/config')).toHaveLength(1);
    expect(home.calls.some((call) => call.method === 'POST')).toBe(false);
  });

  test('a chat typed in the app hears about the home but not about speaking', async () => {
    const { app, prompts } = await openHomeApp();

    await app.chats.createChat({ content: 'How warm is it?', images: [], mode: 'folder' });

    await eventually(() => prompts.length);

    expect(prompts[0]).toContain("The owner's home runs on Home Assistant");
    expect(prompts[0]).not.toContain('read aloud');
    expect(prompts[0]).toContain('use as few as you can');
  });

  test('a voice chat keeps speaking short without the day index', async () => {
    const { app, prompts } = await openHomeApp();

    await app.chats.createChat(
      { content: 'How warm is it?', images: [], mode: 'folder' },
      undefined,
      'voice',
    );

    await eventually(() => prompts.length);

    expect(prompts[0]).toContain('read aloud');
  });
});

describe('home assistant models', () => {
  test("its chats start on the model chosen for them, and a new choice moves today's chat", async () => {
    const { app } = await openHomeApp();
    const key = keyOf((await app.homeAssistant.createVoiceSetup()).setupCode);
    const chosen = { provider: 'fixture', modelId: 'fixture', thinkingLevel: 'high' } as const;

    await expect(
      app.homeAssistant.save({ ...HOME, model: { ...chosen, modelId: 'invented' } }),
    ).rejects.toThrow('available');

    expect((await app.homeAssistant.save({ url: HOME.url, model: chosen })).model).toEqual(chosen);

    await voice(app, `Bearer ${key}`, { text: 'How warm is it?' });

    const [chat] = (await app.dashboard()).chats ?? [];

    const thinking = async () =>
      (await app.conversations.snapshot(chat?.key ?? '')).agent?.thinkingLevel;

    expect(await thinking()).toBe('high');

    await app.homeAssistant.save({
      url: HOME.url,
      model: { ...chosen, thinkingLevel: 'low' },
    });

    expect(await thinking()).toBe('low');

    expect((await app.homeAssistant.save({ url: HOME.url, fast: true })).fast).toBe(true);
    expect((await app.conversations.snapshot(chat?.key ?? '')).agent.fast).toBe(true);

    const cleared = await app.homeAssistant.save({ url: HOME.url, model: null });

    expect(cleared.model).toBeUndefined();
    expect(cleared.fast).toBe(true);
    expect(await thinking()).not.toBe('low');
  });
});
