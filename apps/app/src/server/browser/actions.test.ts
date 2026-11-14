import { afterEach, expect, setSystemTime, test } from 'bun:test';

import type { DevServer } from '@visor/shared/dev-servers';

import { sharedDevServers } from './actions';

afterEach(() => {
  setSystemTime();
});

const SERVER: DevServer = {
  port: 5173,
  url: 'http://localhost:5173/',
  title: 'Aperture',
  command: 'node',
};

test('panes polling close together share one look at the ports, and look again after it', async () => {
  let looks = 0;

  const devServers = sharedDevServers(async () => {
    looks += 1;

    return [SERVER];
  });

  const page = () => new AbortController().signal;

  setSystemTime(new Date('2026-11-13T09:00:00.000Z'));
  expect(await devServers(page())).toEqual([SERVER]);
  expect(await devServers(page())).toEqual([SERVER]);
  expect(looks).toBe(1);

  setSystemTime(new Date('2026-11-13T09:00:05.000Z'));
  expect(await devServers(page())).toEqual([SERVER]);
  expect(looks).toBe(2);
});

test('a page that goes away stops waiting, and the look still answers the next one', async () => {
  const look = Promise.withResolvers<DevServer[]>();
  let looks = 0;

  const devServers = sharedDevServers(() => {
    looks += 1;

    return look.promise;
  });

  const gone = new AbortController();
  const first = devServers(gone.signal);
  const next = devServers(new AbortController().signal);

  gone.abort(new Error('The page went away.'));
  look.resolve([SERVER]);

  await expect(first).rejects.toThrow('The page went away.');
  expect(await next).toEqual([SERVER]);
  expect(looks).toBe(1);
});
