import { expect, test } from 'bun:test';

import { isPrivateHost, isThisComputer, reachedHosts } from './local-address';

const hostname = (address: string) => new URL(address).hostname;

test.each([
  'http://localhost/',
  'http://localhost./',
  'http://app.localhost/',
  'http://app.localhost./',
  'http://127.0.0.1:3141/',
  'http://127.0.0.2/',
  'http://127.255.255.254/',
  'http://127.1/',
  'http://0x7f000001/',
  'http://0.0.0.0/',
  'http://[::]/',
  'http://[::1]/',
  'http://[0:0:0:0:0:0:0:1]/',
  'http://[::ffff:7f00:1]/',
  'http://[::ffff:127.0.0.1]/',
  'http://[::ffff:127.9.8.7]/',
  'http://[::ffff:0.0.0.0]/',
])('%s is this computer', (address) => {
  expect(isThisComputer(hostname(address))).toBe(true);
});

test.each([
  'https://example.com/',
  'http://127.example.com/',
  'http://128.0.0.1/',
  'http://10.0.0.1/',
  'http://[::ffff:8.8.8.8]/',
  'http://[::2]/',
  'http://localhost.example.com/',
])('%s is another host', (address) => {
  expect(isThisComputer(hostname(address))).toBe(false);
});

test.each([
  'http://10.0.0.1/',
  'http://192.168.1.20:3141/',
  'http://172.16.0.1/',
  'http://169.254.169.254/',
  'http://[fd12::1]/',
  'http://[fe80::1]/',
  'http://[::ffff:192.168.0.1]/',
  'http://localhost/',
])('%s is a private address', (address) => {
  expect(isPrivateHost(hostname(address))).toBe(true);
});

test.each([
  'https://example.com/',
  'http://8.8.8.8/',
  'http://172.32.0.1/',
  'http://[2001:db8::1]/',
])('%s is a public address', (address) => {
  expect(isPrivateHost(hostname(address))).toBe(false);
});

test('a name reaches every address it resolves to, written as URL hosts', async () => {
  const resolve = async () => ['93.184.216.34', '::1', '::ffff:127.0.0.1'];

  expect(await reachedHosts('rebound.example', resolve)).toEqual([
    'rebound.example',
    '93.184.216.34',
    '[::1]',
    '[::ffff:7f00:1]',
  ]);
  expect((await reachedHosts('rebound.example', resolve)).some(isThisComputer)).toBe(true);
  expect(await reachedHosts('[::1]', resolve)).toEqual(['[::1]']);
  expect(
    await reachedHosts('gone.example', async () => {
      throw new Error('ENOTFOUND');
    }),
  ).toEqual(['gone.example']);
});
