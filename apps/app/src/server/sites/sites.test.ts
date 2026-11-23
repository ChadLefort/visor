import { afterAll, expect, test } from 'bun:test';

import type { Ticket, TicketService } from '@visor/shared/types';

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

const item = (services: TicketService[]) =>
  ({ key: 'PROJ-12', summary: 'Checkout keeps the cart', services }) as Ticket;

const fixture = (origin = 'http://127.0.0.1:3141', tickets: Ticket[] = []) => {
  let running = [board];

  const sites = createSites({
    devServers: async () => running,
    dashboard: async () => ({ tickets }),
    origin,
  });

  return { sites, stopAll: () => (running = []), signal: AbortSignal.timeout(5000) };
};

// A phone holds no session on the Visor that lists the site when it views it as a linked instance,
// or none the mirror's host would get: the address alone signs it in, once, and then the cookie does.
const openListed = async (address: string) => {
  const signIn = await fetch(address, { redirect: 'manual' });
  const cookie = signIn.headers.get('set-cookie')?.split(';')[0] ?? '';
  const page = await fetch(signIn.headers.get('location') ?? '', { headers: { cookie } });

  return { page, cookie };
};

test('a listed address opens its site with no other session, which serves it until it stops', async () => {
  const { sites, stopAll, signal } = fixture();
  const [listed] = await sites.list(signal);
  const address = listed?.address ?? '';
  const { page, cookie } = await openListed(address);

  expect(await page.text()).toBe('board');
  expect((await fetch(address, { redirect: 'manual' })).status).toBe(401);

  const [again] = await sites.list(signal);

  expect(again?.address).not.toBe(address);
  expect((await openListed(again?.address ?? '')).page.status).toBe(200);

  stopAll();
  await sites.list(signal);

  await expect(fetch(new URL(address).origin, { headers: { cookie } })).rejects.toThrow();
  sites.close();
});

test('an API a workspace runs is neither listed nor mirrored', async () => {
  const api = item([{ service: 'api', kind: 'api', origin: board.url }]);
  const { sites, signal } = fixture('http://127.0.0.1:3141', [api]);

  expect(await sites.list(signal)).toEqual([]);
  expect(await sites.server(`localhost-${board.port}`, signal)).toBeUndefined();
  sites.close();
});

test("a proxy route to an API in a project's catalogue is neither listed nor mirrored", async () => {
  const asked: string[][] = [];

  const sites = createSites({
    devServers: async () => [{ ...board, service: 'chamber-api' }],
    dashboard: async () => ({ tickets: [], projects: [{ path: '/src/chambers' }] }),
    origin: 'http://127.0.0.1:3141',
    serviceKinds: async (repos) => {
      asked.push([...repos]);

      return new Map([['chamber-api', 'api']]);
    },
  });

  const signal = AbortSignal.timeout(5000);

  expect(await sites.list(signal)).toEqual([]);
  expect(await sites.server(`localhost-${board.port}`, signal)).toBeUndefined();
  expect(asked[0]).toEqual(['/src/chambers']);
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
  });

  const [listed] = await sites.list(AbortSignal.timeout(5000));

  expect(new URL(listed?.address ?? '').hostname).toBe('localhost');
  sites.close();
});
