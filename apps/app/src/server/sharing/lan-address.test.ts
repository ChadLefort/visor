import { expect, test } from 'bun:test';

import { discoverLanAddress, macGateway } from './lan-address';

test('LAN discovery uses fixed macOS commands and the default-route interface', async () => {
  const calls: [string, string[]][] = [];

  const address = await discoverLanAddress({
    platform: 'darwin',
    run: async (file, args) => {
      calls.push([file, args]);

      return calls.length === 1
        ? 'route to: default\n  interface: en7\n  flags: <UP>\n'
        : '10.0.1.20\n';
    },
  });

  expect(address).toBe('10.0.1.20');
  expect(calls).toEqual([
    ['/sbin/route', ['-n', 'get', 'default']],
    ['/usr/sbin/ipconfig', ['getifaddr', 'en7']],
  ]);
});

test('Linux discovery reads the source address of the default route', async () => {
  const calls: [string, string[]][] = [];

  const address = await discoverLanAddress({
    platform: 'linux',
    run: async (file, args) => {
      calls.push([file, args]);

      return '1.1.1.1 via 10.0.5.1 dev eth0 src 10.0.5.226 uid 1000 \n    cache \n';
    },
  });

  expect(address).toBe('10.0.5.226');
  expect(calls).toEqual([['/usr/sbin/ip', ['-4', 'route', 'get', '1.1.1.1']]]);

  await expect(
    discoverLanAddress({ platform: 'linux', run: async () => 'unreachable\n' }),
  ).rejects.toThrow('IPv4');
});

test('LAN discovery rejects missing, ambiguous and unsafe interfaces before ipconfig', async () => {
  for (const route of [
    '',
    'interface: en0;touch\n',
    'interface: -en0\n',
    'interface: en0\ninterface: en1\n',
  ]) {
    let calls = 0;

    await expect(
      discoverLanAddress({
        platform: 'darwin',
        run: async () => {
          calls += 1;

          return route;
        },
      }),
    ).rejects.toThrow('interface');
    expect(calls).toBe(1);
  }
});

test('LAN discovery rejects invalid IPv4 output and command failures', async () => {
  for (const address of ['', '::1', '127.0.0.1', '0.0.0.0', '224.0.0.1', '10.0.1.20\n10.0.1.21']) {
    await expect(
      discoverLanAddress({
        platform: 'darwin',
        run: async (file) => (file === '/sbin/route' ? 'interface: en0\n' : address),
      }),
    ).rejects.toThrow('IPv4');
  }

  await expect(discoverLanAddress({ platform: 'win32' })).rejects.toThrow('macOS or Linux');
  await expect(
    discoverLanAddress({
      platform: 'darwin',
      run: async () => {
        throw new Error('command failed');
      },
    }),
  ).rejects.toThrow('command failed');
});

test("the Mac's gateway is the default route's LAN router, and none before the network is up", async () => {
  const route = (output: string) => async () => output;

  expect(
    await macGateway(route('route to: default\n    gateway: 192.168.1.1\n  interface: en0\n')),
  ).toBe('192.168.1.1');
  expect(await macGateway(route('route to: default\n  interface: utun4\n'))).toBeUndefined();
  expect(await macGateway(route('    gateway: fe80::1%en0\n'))).toBeUndefined();
  expect(
    await macGateway(async () => {
      throw new Error('/sbin/route failed.');
    }),
  ).toBeUndefined();
});
