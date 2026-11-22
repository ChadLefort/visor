import { expect, test } from 'bun:test';

import adverts from './adverts.fixtures.json';
import { browseVisors, foundFrom } from './browse';
import { mdnsFor } from './mdns';

const CAKE = 'aaaaaaaaaaaaaaaa';
const SELF = 'bbbbbbbbbbbbbbbb';
const CA = 'c'.repeat(64);

test("Bonjour browsing reads each name's TXT pairs, spaces escaped, asking each name once", async () => {
  const asked: string[][] = [];

  const mdns = mdnsFor({
    platform: 'darwin',
    which: () => undefined,
    run: async (command) => {
      asked.push(command);

      if (command[1] === '-B')
        return `Browsing for _visor._tcp
DATE: ---Thu 20 Nov 2026---
12:00:00.000  ...STARTING...
Timestamp     A/R    Flags  if Domain               Service Type         Instance Name
12:00:00.100  Add        3   6 local.               _visor._tcp.         Mac M3
12:00:00.100  Add        2   6 local.               _visor._tcp.         Cake
12:00:00.150  Add        2   6 local.               _visor._tcp.         Cake
12:00:00.200  Rmv        0   6 local.               _visor._tcp.         Gone`;

      const id = command[2] === 'Cake' ? CAKE : SELF;

      return `Lookup ${command[2]}._visor._tcp.local
12:00:00.000  x._visor._tcp.local. can be reached at y.local.:3141 (interface 6)
 id=${id} v=1 url=https://visor-${id}.local:3141 name=${command[2]?.replace(' ', '\\ ')} icon=laptop`;
    },
  });

  expect(await browseVisors(mdns, SELF)).toEqual([
    { id: CAKE, name: 'Cake', url: `https://visor-${CAKE}.local:3141`, icon: 'laptop' },
  ]);
  expect(await browseVisors(mdns, CAKE)).toEqual([
    { id: SELF, name: 'Mac M3', url: `https://visor-${SELF}.local:3141`, icon: 'laptop' },
  ]);
  expect(asked.filter((command) => command[1] === '-L')).toHaveLength(4);
});

test('Avahi browsing reads resolved rows', async () => {
  const mdns = mdnsFor({
    platform: 'linux',
    which: (name) => `/usr/bin/${name}`,
    run: async () => `+;eth0;IPv4;Cake;_visor._tcp;local
=;eth0;IPv4;Cake;_visor._tcp;local;visor-cake.local;10.0.1.30;3141;"ca=${CA}" "url=https://visor-cake.local:3141" "v=1" "id=${CAKE}"`,
  });

  expect(await browseVisors(mdns, SELF)).toEqual([
    { id: CAKE, name: 'Cake', url: 'https://visor-cake.local:3141', ca: CA },
  ]);
});

// The iPhone app reads the same cases, since it browses for itself.
test.each(adverts)('an advert: $name', ({ service, txt, found }) => {
  const parsed: unknown = foundFrom(
    service,
    Object.entries(txt).map(([key, value]) => `${key}=${value}`),
  );

  expect(parsed).toEqual(found ?? undefined);
});
