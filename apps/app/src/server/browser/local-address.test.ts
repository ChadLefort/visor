import { expect, test } from 'bun:test';

import { isThisComputer } from './local-address';

const hostname = (address: string) => new URL(address).hostname;

test('every way URL writes this computer is caught', () => {
  for (const address of [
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
  ]) {
    expect(isThisComputer(hostname(address))).toBe(true);
  }
});

test('other hosts, including names that only look local, are not this computer', () => {
  for (const address of [
    'https://example.com/',
    'http://127.example.com/',
    'http://128.0.0.1/',
    'http://10.0.0.1/',
    'http://[::ffff:8.8.8.8]/',
    'http://[::2]/',
    'http://localhost.example.com/',
  ]) {
    expect(isThisComputer(hostname(address))).toBe(false);
  }
});
