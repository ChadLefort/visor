import { afterAll, expect, test } from 'bun:test';

import type { DevServer } from '@/server/browser/dev-servers';

import { createSites } from './sites';

const site = Bun.serve({ hostname: '127.0.0.1', port: 0, fetch: () => new Response('board') });

afterAll(() => site.stop(true));

const board: DevServer = {
  port: site.port ?? 0,
  url: `http://localhost:${site.port}/`,
  title: 'Board',
  command: 'bun',
};

const fixture = (origin = 'http://127.0.0.1:3141') => {
  let running = [board];

  const sites = createSites({
    devServers: async () => running,
    dashboard: async () => ({ tickets: [] }),
    origin,
    signedIn: async () => true,
  });

  return { sites, stopAll: () => (running = []), signal: AbortSignal.timeout(5000) };
};

test('a running site opens at its mirror, which serves it until the server stops', async () => {
  const { sites, stopAll, signal } = fixture();
  const [listed] = await sites.list(signal);
  const address = listed?.address ?? '';

  expect(await (await fetch(address)).text()).toBe('board');

  stopAll();
  await sites.list(signal);

  await expect(fetch(address)).rejects.toThrow();
  sites.close();
});

test("Visor's own port is never a site", async () => {
  const { sites, signal } = fixture(`http://127.0.0.1:${site.port}`);

  expect(await sites.list(signal)).toEqual([]);
  sites.close();
});

test('the phone opens sites where it reaches Visor, its LAN name when sharing is on', async () => {
  const lan = { address: '127.0.0.1', hostname: 'localhost' };

  const sites = createSites({
    devServers: async () => [board],
    dashboard: async () => ({ tickets: [] }),
    origin: 'http://127.0.0.1:3141',
    lan: () => lan,
    signedIn: async () => true,
  });

  const [listed] = await sites.list(AbortSignal.timeout(5000));

  expect(new URL(listed?.address ?? '').hostname).toBe('localhost');
  sites.close();
});
