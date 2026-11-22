import { expect, test } from 'bun:test';

import { createAdvertiser } from './advertise';
import { mdnsFor } from './mdns';

const linux = (which: (name: string) => string | undefined) =>
  mdnsFor({ platform: 'linux', which, run: async () => '', stopMatching: () => {} });

const advert = {
  id: '0123456789abcdef',
  name: 'Studio',
  hostname: 'visor-studio.local',
  address: '10.0.1.30',
  port: 3141,
  txt: { v: '1', url: 'https://visor-studio.local:3141', name: 'x'.repeat(300) },
};

test('Linux advertises the name, HTTPS and Visor itself with Avahi, when it has Avahi', () => {
  expect(linux(() => '/usr/bin/avahi-publish').advertCommands(advert)).toEqual([
    ['/usr/bin/avahi-publish', '-a', '-R', 'visor-studio.local', '10.0.1.30'],
    ['/usr/bin/avahi-publish', '-s', '-H', 'visor-studio.local', 'Visor', '_https._tcp', '3141'],
    [
      '/usr/bin/avahi-publish',
      '-s',
      '-H',
      'visor-studio.local',
      'Studio',
      '_visor._tcp',
      '3141',
      'id=0123456789abcdef',
      'v=1',
      'url=https://visor-studio.local:3141',
    ],
  ]);
  expect(linux(() => undefined).advertCommands(advert)).toEqual([]);
});

test("Linux clears the publishers a dead backend left, and only Visor's", () => {
  const stale: string[] = [];

  const mdns = mdnsFor({
    platform: 'linux',
    which: () => '/usr/bin/avahi-publish',
    run: async () => '',
    stopMatching: (pattern) => stale.push(pattern),
  });

  createAdvertiser(mdns, () => ({ kill: () => {} })).update(advert);

  const [pattern] = stale;
  const matches = (command: string[]) => new RegExp(pattern ?? '$^').test(command.join(' '));
  const before = mdns.advertCommands({ ...advert, name: 'Old', address: '10.0.1.9', port: 3000 });

  expect([...mdns.advertCommands(advert), ...before].every(matches)).toBe(true);
  expect(matches(['/usr/bin/avahi-publish', '-s', 'Printer', '_ipp._tcp', '631'])).toBe(false);
  expect(matches(['/usr/bin/avahi-publish', '-a', '-R', 'printer.local', '10.0.1.9'])).toBe(false);
  expect(
    matches(['/usr/bin/avahi-publish', '-s', '-H', 'nas.local', 'Files', '_https._tcp', '443']),
  ).toBe(false);
});

test('the advertiser clears stale publishers once, then replaces its own only when what it says changes', () => {
  const spawned: string[][] = [];
  const killed: string[][] = [];
  const stale: string[] = [];

  const mac = mdnsFor({
    platform: 'darwin',
    which: () => undefined,
    run: async () => '',
    stopMatching: (pattern) => stale.push(pattern),
  });

  const advertiser = createAdvertiser(mac, (command) => {
    spawned.push(command);

    return { kill: () => killed.push(command) };
  });

  advertiser.update(advert);
  advertiser.update(advert);
  expect(spawned).toHaveLength(1);

  advertiser.update({ ...advert, port: 3142 });
  expect(spawned).toHaveLength(2);
  expect(killed).toEqual([spawned[0] ?? []]);

  advertiser.update(undefined);
  expect(killed).toHaveLength(2);
  expect(stale).toHaveLength(1);
});
