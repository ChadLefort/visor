import { expect, test } from 'bun:test';
import type { NetworkInterfaceInfo, networkInterfaces } from 'node:os';

import { createAdvertiser } from './advertise';
import { mdnsFor } from './mdns';

type Interfaces = ReturnType<typeof networkInterfaces>;

const linux = (which: (name: string) => string | undefined, interfaces: Interfaces = {}) =>
  mdnsFor({
    platform: 'linux',
    which,
    run: async () => '',
    stopMatching: () => {},
    interfaces: () => interfaces,
  });

const MAC = '00:00:00:00:00:00';

const ipv4 = (address: string): NetworkInterfaceInfo => ({
  address,
  family: 'IPv4',
  netmask: '255.255.255.0',
  mac: MAC,
  internal: false,
  cidr: null,
});

const ipv6 = (address: string): NetworkInterfaceInfo => ({
  address,
  family: 'IPv6',
  netmask: 'ffff:ffff:ffff:ffff::',
  mac: MAC,
  internal: false,
  cidr: null,
  scopeid: 2,
});

const alive = { exitCode: null, signalCode: null };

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

test('Linux also gives the name an IPv6 address from the same interface, so a Mac never waits for one', () => {
  const publish = () => '/usr/bin/avahi-publish';

  const addresses = (interfaces: Interfaces) =>
    linux(publish, interfaces)
      .advertCommands(advert)
      .filter((command) => command[1] === '-a')
      .map((command) => command.at(-1));

  const wifi = [ipv4('10.0.1.30'), ipv6('2001:db8::30'), ipv6('fe80::30')];

  expect(addresses({ wlan0: wifi, eth0: [ipv6('fe80::99')] })).toEqual(['10.0.1.30', 'fe80::30']);
  expect(addresses({ wlan0: wifi.slice(0, 2) })).toEqual(['10.0.1.30', '2001:db8::30']);
  expect(addresses({ wlan0: wifi.slice(0, 1), eth0: [ipv6('fe80::99')] })).toEqual(['10.0.1.30']);

  const interfaces = { wlan0: wifi };
  const spawned: string[][] = [];

  const advertiser = createAdvertiser(
    mdnsFor({
      platform: 'linux',
      which: publish,
      run: async () => '',
      stopMatching: () => {},
      interfaces: () => interfaces,
    }),
    (command) => {
      spawned.push(command);

      return { kill: () => {}, ...alive };
    },
  );

  advertiser.update(advert);
  interfaces.wlan0 = [ipv4('10.0.1.30'), ipv6('fe80::31')];
  advertiser.update(advert);
  expect(spawned.filter((command) => command[1] === '-a').map((command) => command.at(-1))).toEqual(
    ['10.0.1.30', 'fe80::30', '10.0.1.30', 'fe80::31'],
  );
});

test("Linux clears the publishers a dead backend left, and only Visor's", () => {
  const stale: string[] = [];

  const mdns = mdnsFor({
    platform: 'linux',
    which: () => '/usr/bin/avahi-publish',
    run: async () => '',
    stopMatching: (pattern) => stale.push(pattern),
  });

  createAdvertiser(mdns, () => ({ kill: () => {}, ...alive })).update(advert);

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

    return { kill: () => killed.push(command), ...alive };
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

test('the advertiser starts everything again once one of its publishers has exited', () => {
  const spawned: { command: string[]; kill: () => void; exitCode: number | null }[] = [];
  const killed: string[][] = [];

  const advertiser = createAdvertiser(
    linux(() => '/usr/bin/avahi-publish'),
    (command) => {
      const publisher = { command, kill: () => killed.push(command), ...alive };

      spawned.push(publisher);

      return publisher;
    },
  );

  advertiser.update(advert);

  const [address, https, visor] = spawned;

  if (!address || !https || !visor) throw new Error('Expected three publishers.');

  address.exitCode = 1;
  advertiser.update(advert);

  expect(spawned.slice(3).map(({ command }) => command)).toEqual([
    address.command,
    https.command,
    visor.command,
  ]);
  expect(killed).toEqual(expect.arrayContaining([https.command, visor.command]));

  advertiser.update(advert);
  expect(spawned).toHaveLength(6);
});
