import { expect, test } from 'bun:test';

import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ToolExecutionApi } from '@earendil-works/pi-durable';

import { ItemDoc } from '~/server/workflow/documents';

import { createHomeAssistantClient } from './client';
import { createHomeAssistantExtension } from './tools';

const LAMP = {
  entity_id: 'light.lamp',
  state: 'on',
  attributes: { friendly_name: 'Lamp' },
};

const ANSWERS: Record<string, unknown> = {
  '/api/config': {
    location_name: 'Home',
    version: '2026.9.4',
    time_zone: 'America/Chicago',
    language: 'en',
    unit_system: { temperature: '°F' },
  },
  '/api/states': [LAMP],
  '/api/services': [
    {
      domain: 'weather',
      services: { get_forecasts: { description: 'Forecasts', response: { optional: false } } },
    },
    {
      domain: 'music_assistant',
      services: { search: { description: 'Search', response: { optional: false } } },
    },
  ],
  '/api/services/light/turn_on': [],
  '/api/services/music_assistant/search?return_response': {
    changed_states: [],
    service_response: { tracks: [{ name: 'Still Alive', lyrics: 'x'.repeat(5000) }] },
  },
  '/api/services/weather/get_forecasts?return_response': {
    changed_states: [],
    service_response: { 'weather.home': { forecast: [{ condition: 'sunny' }] } },
  },
};

const FAILING = '/api/services/cover/open_cover';

type Options = { sandboxed?: boolean; asked?: string[] };

const call = async (
  args: Record<string, unknown>,
  { sandboxed = false, asked = [] }: Options = {},
) => {
  const client = createHomeAssistantClient(
    async () => ({ url: 'http://home.test', token: 'fixture' }),
    (async (input: string) => {
      const { pathname, search } = new URL(input);
      const path = `${pathname}${search}`;
      const answer = ANSWERS[path];

      asked.push(path);

      if (path === FAILING) return new Response('Server error', { status: 500 });

      return answer ? Response.json(answer) : new Response('Bad request', { status: 400 });
    }) as unknown as typeof fetch,
  );

  const [tool] = createHomeAssistantExtension({ client }).tools ?? [];

  const api = {
    conversationId: 1,
    commit: async () => false,
    snapshot: async (doc: unknown) =>
      doc === ItemDoc ? { item: { kind: 'chat', sandboxed } } : undefined,
  } as unknown as ToolExecutionApi;

  const result = await tool?.execute({ action: 'call_service', ...args }, api, BACKGROUND_CONTEXT);

  return JSON.stringify(result?.output);
};

test('a call that changed nothing says how each entity is, and which one the home lacks', async () => {
  const answer = await call({
    domain: 'light',
    service: 'turn_on',
    entity_id: ['light.lamp', 'light.attic'],
  });

  expect(answer).toContain('Sent.');
  expect(answer).toContain('Lamp: on');
  expect(answer).toContain('light.attic: no such entity');
});

test('a service that only answers gives its answer', async () => {
  expect(
    await call({ domain: 'weather', service: 'get_forecasts', entity_id: 'weather.home' }),
  ).toContain('sunny');
  expect(
    await call({ domain: 'music_assistant', service: 'search', data: { name: 'Still Alive' } }),
  ).toMatch(/Still Alive.*The answer is cut here/s);
});

test('a service that failed is not called a second time', async () => {
  const asked: string[] = [];

  await expect(call({ domain: 'cover', service: 'open_cover' }, { asked })).rejects.toThrow();
  expect(asked.filter((path) => path.startsWith('/api/services'))).toEqual([FAILING]);
});

test("a sandboxed chat can't reach the home", async () => {
  await expect(call({ domain: 'light', service: 'turn_on' }, { sandboxed: true })).rejects.toThrow(
    'sandboxed',
  );
});

test('a service the home refuses points at the ones it has', async () => {
  await expect(call({ domain: 'light', service: 'glow' })).rejects.toThrow(
    '`list_services` shows what light offers',
  );
});
