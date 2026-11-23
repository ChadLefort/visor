import { expect, test } from 'bun:test';

import type { Ticket } from '@visor/shared/types';

import type { DevServer } from '@/server/browser/dev-servers';

import { listSites, shownServers, siteId } from './list';

const server = (url: string, port: number, title = ''): DevServer => ({
  port,
  url,
  title,
  command: 'node',
});

const item = (fields: Partial<Ticket>) =>
  ({ key: 'PROJ-12', summary: 'Checkout keeps the cart', ...fields }) as Ticket;

const mirrored = (id: string) => `https://visor.local:${id.length + 50000}/`;

test('a site goes by its proxy name, or by its port on any loopback address', () => {
  expect(siteId('http://web.proj-12.shop.localhost/')).toBe('web.proj-12.shop.localhost');
  expect(siteId('http://127.0.0.1:5173')).toBe('localhost-5173');
  expect(siteId('http://[::1]:5173/')).toBe(siteId('http://localhost:5173/'));
});

test('a running server says which conversation started it, by its proxy name or its port', () => {
  const owner = item({
    services: [
      {
        service: 'web',
        origin: 'http://web.proj-12.shop.localhost',
        local: 'http://localhost:4100',
      },
    ],
  });

  const sites = listSites(
    [
      server('http://web.proj-12.shop.localhost/', 80, 'Shop'),
      server('http://localhost:3000/', 3000),
    ],
    [owner],
    mirrored,
  );

  expect(sites.map(({ id, owner }) => [id, owner?.key, owner?.service])).toEqual([
    ['web.proj-12.shop.localhost', 'PROJ-12', 'web'],
    ['localhost-3000', undefined, undefined],
  ]);
  expect(sites[0]?.address).toBe(mirrored('web.proj-12.shop.localhost'));
});

test('what a conversation started and no longer answers is listed once, stopped, with nowhere to open', () => {
  const services = [{ service: 'api', origin: 'http://api.proj-12.shop.localhost' }];

  const sites = listSites([], [item({ services }), item({ key: 'PROJ-13', services })], mirrored);

  expect(sites).toHaveLength(1);
  expect(sites[0]).toMatchObject({ id: 'api.proj-12.shop.localhost', running: false });
  expect(sites[0]?.address).toBeUndefined();
});

test('a proxied service still answering on its own port is not stopped', () => {
  const services = [
    { service: 'web', origin: 'http://web.proj-12.shop.localhost', local: 'http://localhost:4100' },
  ];

  const sites = listSites([server('http://localhost:4100/', 4100)], [item({ services })], mirrored);

  expect(sites.map(({ running }) => running)).toEqual([true]);
});

test('a phone mode client opens at the address the phone reaches itself', () => {
  const phone = [{ service: 'web', urls: ['http://192.168.1.20:4300'] }];

  const [site] = listSites([server('http://localhost:4300/', 4300)], [item({ phone })], mirrored);

  expect(site?.address).toBe('http://192.168.1.20:4300');
  expect(site?.owner).toMatchObject({ key: 'PROJ-12', service: 'web' });
});

test('a running site Visor has nowhere to mirror has no address to open', () => {
  const [site] = listSites([server('http://localhost:3000/', 3000)], [], () => undefined);

  expect(site).toMatchObject({ running: true, localUrl: 'http://localhost:3000/' });
  expect(site?.address).toBeUndefined();
});

test('an icon loads through Visor for the phone, and at its own address on this computer', () => {
  const [site] = listSites(
    [{ ...server('http://localhost:5173/', 5173), icon: 'http://localhost:5173/favicon.svg' }],
    [],
    mirrored,
  );

  expect(site?.icon).toBe('/api/sites/localhost-5173/icon');
  expect(site?.localIcon).toBe('http://localhost:5173/favicon.svg');
});

test('an API a workspace runs is never a site, running or stopped, and an unnamed server stays', () => {
  const services = [
    { service: 'api', kind: 'api' as const, origin: 'http://api.proj-12.shop.localhost' },
    { service: 'web', kind: 'client' as const, origin: 'http://web.proj-12.shop.localhost' },
    {
      service: 'admin-api',
      kind: 'api' as const,
      origin: 'http://admin.proj-12.shop.localhost',
      local: 'http://localhost:4200',
    },
  ];

  const servers = shownServers(
    [
      server('http://api.proj-12.shop.localhost/', 80),
      server('http://localhost:4200/', 4200),
      server('http://localhost:8080/', 8080),
    ],
    [item({ services })],
  );

  expect(servers.map(({ url }) => url)).toEqual(['http://localhost:8080/']);
  expect(listSites(servers, [item({ services })], mirrored).map(({ id }) => id)).toEqual([
    'localhost-8080',
    'web.proj-12.shop.localhost',
  ]);
});
