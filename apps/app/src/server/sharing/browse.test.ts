import { expect, test } from 'bun:test';

import { avahiFound, browsedNames, browseVisors, foundFrom, lookedUpPairs } from './browse';
import { mdnsFor } from './mdns';

const CAKE = 'aaaaaaaaaaaaaaaa';
const SELF = 'bbbbbbbbbbbbbbbb';
const CA = 'c'.repeat(64);

test("Bonjour browsing reads names, then each one's TXT pairs, spaces escaped", () => {
  expect(
    browsedNames(`Browsing for _visor._tcp
DATE: ---Thu 20 Nov 2026---
12:00:00.000  ...STARTING...
Timestamp     A/R    Flags  if Domain               Service Type         Instance Name
12:00:00.100  Add        3   6 local.               _visor._tcp.         Mac M3
12:00:00.100  Add        2   6 local.               _visor._tcp.         Cake
12:00:00.200  Rmv        0   6 local.               _visor._tcp.         Gone`),
  ).toEqual(['Mac M3', 'Cake']);

  expect(
    lookedUpPairs(`Lookup Mac M3._visor._tcp.local
12:00:00.000  Mac\\032M3._visor._tcp.local. can be reached at mac.local.:3141 (interface 6)
 id=${CAKE} v=1 url=https://visor-m3.local:3141 name=Mac\\ M3 icon=laptop`),
  ).toEqual([`id=${CAKE}`, 'v=1', 'url=https://visor-m3.local:3141', 'name=Mac M3', 'icon=laptop']);
});

test('Avahi browsing reads resolved rows', () => {
  expect(
    avahiFound(
      `+;eth0;IPv4;Cake;_visor._tcp;local
=;eth0;IPv4;Cake;_visor._tcp;local;visor-cake.local;10.0.1.30;3141;"ca=${CA}" "url=https://visor-cake.local:3141" "v=1" "id=${CAKE}"`,
    ),
  ).toEqual([{ id: CAKE, name: 'Cake', url: 'https://visor-cake.local:3141', ca: CA }]);
});

test("an advertisement that isn't Visor's, or isn't HTTPS, is left out, and a bad badge is dropped", () => {
  expect(foundFrom('X', ['v=1', `id=${CAKE}`, 'url=http://visor-cake.local:3141'])).toBeUndefined();
  expect(foundFrom('X', ['v=1', 'url=https://visor-cake.local:3141'])).toBeUndefined();
  expect(
    foundFrom('Cake', [`id=${CAKE}`, 'v=1', 'url=https://visor-cake.local:3141', 'icon=rocket']),
  ).toEqual({ id: CAKE, name: 'Cake', url: 'https://visor-cake.local:3141' });
});

test('browsing leaves this instance out and asks each name once', async () => {
  const asked: string[][] = [];

  const found = await browseVisors(
    mdnsFor({
      platform: 'darwin',
      which: () => undefined,
      run: async (command) => {
        asked.push(command);

        if (command[1] === '-B')
          return [
            '12:00:00.100  Add  3  6 local.  _visor._tcp.  Cake',
            '12:00:00.100  Add  3  6 local.  _visor._tcp.  Mac M3',
          ].join('\n');

        const id = command[2] === 'Cake' ? CAKE : SELF;

        return `x can be reached at y:3141\n id=${id} v=1 url=https://visor-${id}.local:3141`;
      },
    }),
    SELF,
  );

  expect(found).toEqual([{ id: CAKE, name: 'Cake', url: `https://visor-${CAKE}.local:3141` }]);
  expect(asked).toHaveLength(3);
});
