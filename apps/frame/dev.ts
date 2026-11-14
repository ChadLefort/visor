import { resolve } from 'node:path';

import { fixtureVoice, fixtureWeather } from './src/testing/sections.fixture';
import { FIXTURE_CODE, startFrameServer } from './src/testing/server.fixture';

/**
 * `bun run frame:dev`: rebuilds the page as it changes and serves it on a stand-in Visor with fixture
 * sections, where a voice exchange plays every 45 seconds. Nothing reaches Home Assistant, Immich or
 * a real Visor. Open the printed address at 1280 by 800; it pairs itself through the fragment.
 */
const dist = resolve(import.meta.dir, 'dist');
const port = Number(process.env.FRAME_DEV_PORT ?? 5180);

const build = Bun.spawn(['bun', '--bun', 'vite', 'build', '--watch', '--configLoader', 'native'], {
  cwd: import.meta.dir,
  stdout: 'inherit',
  stderr: 'inherit',
});

const server = startFrameServer({ dist, paired: false, port });

server.push('night', { start: '23:00', end: '06:00' });

// FRAME_DEV_WEATHER=celsius shows the Weather tab in Celsius, and =none its empty state.
if (process.env.FRAME_DEV_WEATHER === 'celsius')
  server.push('weather', fixtureWeather(Date.now(), '°C'));

if (process.env.FRAME_DEV_WEATHER === 'none') server.push('weather', { hourly: [], daily: [] });

const exchange = [
  [0, fixtureVoice('listening', { heard: "What's on tomorrow" })],
  [2600, fixtureVoice('thinking', { heard: "What's on tomorrow?" })],
  [
    4400,
    fixtureVoice('speaking', {
      heard: "What's on tomorrow?",
      reply: 'Two things tomorrow: standup at 9:30, then the dentist at noon.',
    }),
  ],
  [
    8400,
    fixtureVoice('idle', {
      heard: "What's on tomorrow?",
      reply: 'Two things tomorrow: standup at 9:30, then the dentist at noon.',
    }),
  ],
] as const;

const voice = setInterval(() => {
  for (const [after, section] of exchange)
    setTimeout(() => server.push('voice', { ...section, at: new Date().toISOString() }), after);
}, 45_000);

console.log(`Frame on ${server.url}#pair=${FIXTURE_CODE}`);

const stop = () => {
  clearInterval(voice);
  server.stop();
  build.kill();
  process.exit(0);
};

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
