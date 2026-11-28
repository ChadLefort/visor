import { expect, test } from 'bun:test';

import { browseVisors } from './browse';
import { mdnsFor } from './mdns';

const STUDIO = 'aaaaaaaaaaaaaaaa';
const SELF = 'bbbbbbbbbbbbbbbb';
const CA = 'c'.repeat(64);

test("Bonjour browsing reads each name's TXT pairs, spaces escaped, asking each name once", async () => {
  const asked: string[][] = [];

  const mdns = mdnsFor({
    platform: 'darwin',
    which: () => undefined,
    stopMatching: () => {},
    run: async (command) => {
      asked.push(command);

      if (command[1] === '-B')
        return `Browsing for _visor._tcp
DATE: ---Thu 20 Nov 2026---
12:00:00.000  ...STARTING...
Timestamp     A/R    Flags  if Domain               Service Type         Instance Name
12:00:00.100  Add        3   6 local.               _visor._tcp.         Lab Mac
12:00:00.100  Add        2   6 local.               _visor._tcp.         Studio
12:00:00.150  Add        2   6 local.               _visor._tcp.         Studio
12:00:00.200  Rmv        0   6 local.               _visor._tcp.         Gone`;

      const id = command[2] === 'Studio' ? STUDIO : SELF;

      return `Lookup ${command[2]}._visor._tcp.local
12:00:00.000  x._visor._tcp.local. can be reached at y.local.:3141 (interface 6)
 id=${id} v=1 url=https://visor-${id}.local:3141 name=${command[2]?.replace(' ', '\\ ')} icon=laptop ca=${CA}`;
    },
  });

  expect(await browseVisors(mdns, SELF)).toEqual([
    {
      id: STUDIO,
      name: 'Studio',
      url: `https://visor-${STUDIO}.local:3141`,
      icon: 'laptop',
      ca: CA,
    },
  ]);
  expect(await browseVisors(mdns, STUDIO)).toEqual([
    {
      id: SELF,
      name: 'Lab Mac',
      url: `https://visor-${SELF}.local:3141`,
      icon: 'laptop',
      ca: CA,
    },
  ]);
  expect(asked.filter((command) => command[1] === '-L')).toHaveLength(4);
});

test('Avahi browsing reads resolved rows', async () => {
  const mdns = mdnsFor({
    platform: 'linux',
    which: (name) => `/usr/bin/${name}`,
    stopMatching: () => {},
    run: async () => `+;eth0;IPv4;Studio;_visor._tcp;local
=;eth0;IPv4;Studio;_visor._tcp;local;visor-studio.local;10.0.1.30;3141;"ca=${CA}" "url=https://visor-studio.local:3141" "v=1" "id=${STUDIO}"`,
  });

  expect(await browseVisors(mdns, SELF)).toEqual([
    { id: STUDIO, name: 'Studio', url: 'https://visor-studio.local:3141', ca: CA },
  ]);
});

test('a row copying another id stays beside it, and only one with an authority and a .local address to pin it at counts', async () => {
  const row = (name: string, pairs: string[]) =>
    `=;eth0;IPv4;${name};_visor._tcp;local;host.local;10.0.1.30;3141;${pairs.map((pair) => `"${pair}"`).join(' ')}`;

  const studio = [`ca=${CA}`, 'url=https://visor-studio.local:3141', 'v=1', `id=${STUDIO}`];

  const mdns = mdnsFor({
    platform: 'linux',
    which: (name) => `/usr/bin/${name}`,
    stopMatching: () => {},
    run: async () =>
      [
        row('Studio', studio),
        // The same id under another authority, and under another address.
        row('Studio', [`ca=${'d'.repeat(64)}`, ...studio.slice(1)]),
        row('Studio', [`ca=${CA}`, 'url=https://visor-mallory.local:3141', 'v=1', `id=${STUDIO}`]),
        // Its owner's own address, with the network name its authority vouches for.
        row('Proxied', [
          `ca=${CA}`,
          'url=https://proxied.home.example',
          'local=https://visor-proxied.local:3141',
          'v=1',
          `id=${'a'.repeat(15)}b`,
        ]),
        // The same row under another network name stays beside it too.
        row('Proxied', [
          `ca=${CA}`,
          'url=https://proxied.home.example',
          'local=https://visor-mallory.local:3141',
          'v=1',
          `id=${'a'.repeat(15)}b`,
        ]),
        // Nothing linking with a code could pin: a public address alone, and no authority.
        row('Elsewhere', [
          `ca=${CA}`,
          'url=https://visor.example.com',
          'v=1',
          `id=${'e'.repeat(16)}`,
        ]),
        row('Bare', ['url=https://visor-bare.local:3141', 'v=1', `id=${'f'.repeat(16)}`]),
      ].join('\n'),
  });

  expect((await browseVisors(mdns, SELF)).map(({ ca, url }) => [ca, url])).toEqual([
    [CA, 'https://visor-studio.local:3141'],
    ['d'.repeat(64), 'https://visor-studio.local:3141'],
    [CA, 'https://visor-mallory.local:3141'],
    [CA, 'https://proxied.home.example'],
    [CA, 'https://proxied.home.example'],
  ]);
  expect((await browseVisors(mdns, SELF)).slice(-2).map(({ local }) => local)).toEqual([
    'https://visor-proxied.local:3141',
    'https://visor-mallory.local:3141',
  ]);
});
