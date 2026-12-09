import { expect, test } from 'bun:test';

import { createLaunchClock } from './launch-clock';

test("the launch starts when the native launcher says, if that's recent", () => {
  const now = 1_700_000_100_000;

  const launchedAt = (env: NodeJS.ProcessEnv) =>
    createLaunchClock(env, () => now).timing().launchedAt;

  const worker = Math.round(performance.timeOrigin);

  expect(launchedAt({ VISOR_LAUNCHED_AT_MS: String(now - 250) })).toBe(now - 250);
  expect(launchedAt({ VISOR_LAUNCHED_AT_MS: String(now + 1) })).toBe(worker);
  expect(launchedAt({ VISOR_LAUNCHED_AT_MS: String(now - 3_600_000) })).toBe(worker);
  expect(launchedAt({ VISOR_LAUNCHED_AT_MS: '12ms' })).toBe(worker);
  expect(launchedAt({})).toBe(worker);
});

test('each step keeps its first time since the launch started', () => {
  let now = 1000;
  const clock = createLaunchClock({ VISOR_LAUNCHED_AT_MS: '1000' }, () => now);

  now = 1180;
  clock.mark('app code');
  now = 1300;
  clock.mark('window');
  clock.loginShell(640);
  clock.environment({ from: 'last launch' });
  now = 1400;
  clock.mark('window');
  clock.environment({ from: 'login shell' });

  expect(clock.timing()).toEqual({
    steps: [
      ['app code', 180],
      ['window', 300],
    ],
    loginShell: 640,
    launchedAt: 1000,
    environment: { from: 'last launch' },
  });
});
