import { afterEach, expect, test } from 'bun:test';

import { FrameVoiceSchema } from '@visor/frame-shared/wire/frame';
import { eventually } from '@visor/testing/eventually.fixture';

import { changeHeard, FAKE_TOKEN, startFakeHome } from '../fake-home.fixture';
import { createHomeAssistantLive } from '../live';
import { createFrameVoice, idleSatellite } from './voice';

const cleanup: (() => unknown)[] = [];

afterEach(async () => {
  for (const close of cleanup.splice(0).reverse()) {
    await close();
  }
});

const fixture = async () => {
  let announcements: ((event: unknown) => void) | undefined;

  const home = startFakeHome({
    commands: (message, reply) => {
      if (message.type !== 'subscribe_events' || message.event_type !== 'call_service') {
        return false;
      }

      reply({ id: message.id, type: 'result', success: true, result: null });
      announcements = (event) => reply({ id: message.id, type: 'event', event });

      return true;
    },
    states: {
      'assist_satellite.kitchen': { s: 'idle', a: { friendly_name: 'Kitchen Voice' }, lc: 1 },
      'assist_satellite.office': { s: 'idle', a: { friendly_name: 'Office Voice' }, lc: 1 },
      'light.ceiling': { s: 'off', a: {} },
    },
  });

  const live = createHomeAssistantLive({
    config: async () => ({ url: home.url, token: FAKE_TOKEN }),
    idleMs: 30,
  });

  const voice = createFrameVoice({ live });
  let heard = 0;

  cleanup.push(
    home.stop,
    live.close,
    voice.close,
    voice.subscribe(() => heard++),
  );
  await eventually(() => live.connected());

  await eventually(() => announcements !== undefined);

  const announce = (service_data: Record<string, unknown>) =>
    announcements?.({
      event_type: 'call_service',
      data: { domain: 'assist_satellite', service: 'announce', service_data },
    });

  return { home, live, voice, heard: () => heard, announce };
};

test("satellite states become the frame's phases, naming the busy satellite", async () => {
  const { home, voice } = await fixture();

  expect(voice.snapshot()).toMatchObject({ phase: 'idle' });
  expect(voice.snapshot().satellite).toBeUndefined();

  const phases: string[] = [];

  for (const [state, phase] of [
    ['listening', 'listening'],
    ['processing', 'thinking'],
    ['responding', 'speaking'],
    ['idle', 'idle'],
  ]) {
    home.change('assist_satellite.kitchen', state ?? '');
    await eventually(() => voice.snapshot().phase === phase);
    phases.push(voice.snapshot().phase);
    expect(FrameVoiceSchema.safeParse(voice.snapshot()).success).toBe(true);
  }

  expect(phases).toEqual(['listening', 'thinking', 'speaking', 'idle']);

  home.change('assist_satellite.office', 'listening');
  await eventually(() => voice.snapshot().satellite === 'Office Voice');
});

test('what Visor heard and said shows until the next listen starts', async () => {
  const { home, live, voice, heard } = await fixture();

  home.change('assist_satellite.kitchen', 'listening');
  await eventually(() => voice.snapshot().phase === 'listening');
  home.change('assist_satellite.kitchen', 'processing');
  await eventually(() => voice.snapshot().phase === 'thinking');

  voice.exchange({ heard: 'Turn on the kitchen' });
  expect(voice.snapshot()).toMatchObject({ phase: 'thinking', heard: 'Turn on the kitchen' });
  voice.exchange({ heard: 'Turn on the kitchen', reply: 'The kitchen is on.' });
  expect(voice.snapshot().reply).toBe('The kitchen is on.');

  home.change('assist_satellite.kitchen', 'idle');
  await eventually(() => voice.snapshot().phase === 'idle');
  expect(voice.snapshot().heard).toBe('Turn on the kitchen');

  home.change('assist_satellite.kitchen', 'listening');
  await eventually(() => voice.snapshot().phase === 'listening');
  expect(voice.snapshot().heard).toBeUndefined();
  expect(voice.snapshot().reply).toBeUndefined();

  const before = heard();
  const ceiling = changeHeard(live, 'light.ceiling');

  home.change('light.ceiling', 'on');
  await ceiling;
  expect(heard()).toBe(before);
});

test('the frame starts the first idle satellite, by id, and none while all are busy', () => {
  const entities = (states: Record<string, string>) => ({
    entities: () =>
      new Map(
        Object.entries(states).map(([id, state]) => [
          id,
          { state, attributes: { friendly_name: `${id.split('.')[1]} voice` } },
        ]),
      ),
  });

  expect(
    idleSatellite(
      entities({
        'assist_satellite.office': 'idle',
        'assist_satellite.kitchen': 'listening',
        'assist_satellite.attic': 'unavailable',
        'light.ceiling': 'idle',
      }),
    ),
  ).toEqual({ id: 'assist_satellite.office', name: 'office voice' });
  expect(idleSatellite(entities({ 'assist_satellite.kitchen': 'responding' }))).toBeUndefined();
});

test("an announcement shows its own words, not the last request's", async () => {
  const { home, voice, announce } = await fixture();

  voice.exchange({ heard: 'Turn on the office lights', reply: 'The office lights are on.' });
  announce({ message: 'Garbage goes out tomorrow.', entity_id: 'assist_satellite.kitchen' });
  home.change('assist_satellite.kitchen', 'responding');
  await eventually(() => voice.snapshot().phase === 'speaking');

  expect(voice.snapshot().heard).toBeUndefined();
  expect(voice.snapshot().reply).toBe('Garbage goes out tomorrow.');

  announce({ media_id: 'media-source://tts/chime' });
  await eventually(() => voice.snapshot().reply === undefined);
  expect(voice.snapshot().heard).toBeUndefined();
});
