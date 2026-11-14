import { afterEach, expect, jest, test } from 'bun:test';

import { eventually } from '@visor/testing/eventually.fixture';

import { createHubSupervisor, type HubSupervisor } from './hub';

const fixture = new URL('./hub.fixture.ts', import.meta.url).pathname;
const opened: HubSupervisor[] = [];

const supervisor = (idleStop = 60_000) => {
  const hub = createHubSupervisor({
    command: () => [process.execPath, fixture],
    args: () => [],
    // oxlint-disable-next-line no-restricted-syntax -- Hands the test's temporary home on to a child, and writes nothing there itself.
    env: () => ({ PATH: process.env.PATH ?? '', HOME: process.env.HOME ?? '' }),
    idleStop,
  });

  opened.push(hub);

  return hub;
};

const alive = async (origin: string) =>
  fetch(`${origin}/healthz`).then(
    (response) => response.status === 401,
    () => false,
  );

afterEach(() => {
  jest.useRealTimers();

  for (const hub of opened.splice(0)) hub.stop();
});

test('starts the hub once on loopback and reads its token from the startup link', async () => {
  const hub = supervisor();
  const [first, second] = await Promise.all([hub.ensure(), hub.ensure()]);

  expect(first).toEqual(second);
  expect(first.origin).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  expect(first.token).toBe('fixture-token');
  expect(hub.running()).toBe(true);
  expect(await alive(first.origin)).toBe(true);
});

test('stops the hub after the last hold lets go and it sits idle', async () => {
  // No idle at all: a stop counted from the ask would land while the hub is still starting.
  const hub = supervisor(0);
  const { origin } = await hub.ensure();
  const release = hub.hold();

  expect(hub.running()).toBe(true);

  // From here the idle clock runs on fake time, which the test moves rather than waits on.
  jest.useFakeTimers();
  jest.advanceTimersByTime(60_000);
  expect(hub.running()).toBe(true);

  release();
  expect(hub.running()).toBe(true);
  jest.advanceTimersByTime(1);
  expect(hub.running()).toBe(false);

  jest.useRealTimers();
  await eventually(async () => !(await alive(origin)));
});

test('starts a new hub after the running one exits', async () => {
  const hub = supervisor();
  const first = await hub.ensure();

  await fetch(`${first.origin}/__exit`).catch(() => undefined);
  await eventually(() => !hub.running());

  const second = await hub.ensure();

  expect(second.origin).not.toBe(first.origin);
  expect(await alive(second.origin)).toBe(true);
});
