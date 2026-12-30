import { expect, test } from 'bun:test';

import { isThisComputer, publicRequests, publicUrl } from './local-address';

const hostname = (address: string) => new URL(address).hostname;

const resolvesPublic = async () => ['93.184.216.34'];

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
  'http://100.100.1.1/',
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
  'http://172.31.255.255/',
  'http://100.64.0.1/',
  'http://100.100.1.1/',
  'http://100.127.255.255/',
  'http://[::ffff:100.100.1.1]/',
  'http://0.1.2.3/',
  'http://198.18.0.1/',
  'http://198.19.255.255/',
  'http://224.0.0.251/',
  'http://255.255.255.255/',
  'http://[64:ff9b::a00:1]/',
  'http://[64:ff9b::1]/',
  'http://[fdff::1]/',
  'http://[febf::1]/',
  'http://[fec0::1]/',
  'http://[2001:db8::1]/',
  'http://[::a00:1]/',
  'http://[::ffff:0:a00:1]/',
])('%s is a private address, so never public', async (address) => {
  expect(await publicUrl(address, resolvesPublic)).toBeUndefined();
});

test.each([
  'https://example.com/',
  'http://8.8.8.8/',
  'http://172.32.0.1/',
  'http://100.63.255.255/',
  'http://100.128.0.1/',
  'http://198.17.255.255/',
  'http://198.20.0.1/',
  'http://[2606:4700::1111]/',
  'http://[64:ff9b::808:808]/',
])('%s is a public address', async (address) => {
  expect(await publicUrl(address, resolvesPublic)).toBe(address);
});

test('a name is asked for at every address it resolves to, written as URL hosts', async () => {
  const resolve = async () => ['93.184.216.34', '2606:4700::1111'];
  const pinned = { headers: { Host: 'site.example' }, tls: { serverName: 'site.example' } };

  expect(await publicRequests('https://site.example/a', resolve)).toEqual([
    { url: 'https://93.184.216.34/a', ...pinned },
    { url: 'https://[2606:4700::1111]/a', ...pinned },
  ]);
  expect(await publicRequests('http://[2606:4700::1111]/', resolve)).toEqual([
    { url: 'http://[2606:4700::1111]/', headers: {} },
  ]);
  expect(
    await publicRequests('https://gone.example/', async () => {
      throw new Error('ENOTFOUND');
    }),
  ).toEqual([]);
});

test('a URL is public only when its name resolves, and only to public addresses', async () => {
  const resolve = async (hostname: string) =>
    ({
      'public.example': ['93.184.216.34', '2606:4700::1111'],
      'mixed.example': ['93.184.216.34', '10.0.0.1'],
      'loopback.example': ['93.184.216.34', '::1'],
      'mapped.example': ['::ffff:127.0.0.1'],
      'link.example': ['fe80::1%en0'],
    })[hostname] ?? [];

  expect(await publicUrl('https://public.example/', resolve)).toBe('https://public.example/');
  expect(await publicUrl('http://8.8.8.8/', resolve)).toBe('http://8.8.8.8/');

  for (const url of [
    'https://mixed.example/',
    'https://loopback.example/',
    'https://mapped.example/',
    'https://link.example/',
    'https://unresolved.example/',
    'ftp://public.example/',
  ]) {
    expect(await publicUrl(url, resolve)).toBeUndefined();
  }
});
