import { expect, test } from 'bun:test';

import { isThisComputer } from './local-address';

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

// Including names that only look local.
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
