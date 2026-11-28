import { expect, test } from 'bun:test';

import { LINKED_SIGN_IN_PATH } from '@visor/shared/link';

import {
  cameOverNetwork,
  rejectUntrustedRequest,
  requestOrigin,
  transportHeaders,
} from './request-policy';

const own = 'http://127.0.0.1:3141';

const request = (headers: Record<string, string>) =>
  new Request(own, { method: 'POST', headers: new Headers(headers) });

test('Chromium’s Origin: null counts as ours only when the browser says it’s same-origin', () => {
  expect(requestOrigin(request({ Origin: 'null', 'Sec-Fetch-Site': 'same-origin' }), own)).toBe(
    own,
  );
  expect(requestOrigin(request({ Origin: 'null', 'Sec-Fetch-Site': 'cross-site' }), own)).toBe(
    'null',
  );
  expect(requestOrigin(request({ Origin: 'null' }), own)).toBe('null');
  expect(requestOrigin(request({ Origin: 'https://evil.test' }), own)).toBe('https://evil.test');
  expect(requestOrigin(request({}), own)).toBeNull();
});

test("refuses another port's page loading from it, but still opens as a page from there", () => {
  const get = (path: string, headers: Record<string, string>) =>
    rejectUntrustedRequest(
      new Request(`${own}${path}`, { headers: { host: '127.0.0.1:3141', ...headers } }),
      { origin: own },
    )?.status;

  const navigate = { 'sec-fetch-site': 'same-site', 'sec-fetch-mode': 'navigate' };

  expect(
    get('/api/dashboard', { 'sec-fetch-site': 'same-site', 'sec-fetch-mode': 'no-cors' }),
  ).toBe(403);
  expect(get('/api/dashboard', { 'sec-fetch-site': 'same-site', 'sec-fetch-mode': 'cors' })).toBe(
    403,
  );
  expect(get('/api/dashboard', { ...navigate, 'sec-fetch-dest': 'iframe' })).toBe(403);
  expect(get('/', { ...navigate, 'sec-fetch-dest': 'document' })).toBeUndefined();
  expect(get(LINKED_SIGN_IN_PATH, { ...navigate, 'sec-fetch-dest': 'document' })).toBeUndefined();
  expect(
    get('/api/dashboard', { 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors' }),
  ).toBeUndefined();
});

test('counts a request as from this machine only when the API marked it so', () => {
  const local = transportHeaders(new Headers(), '127.0.0.1');

  expect(cameOverNetwork(local)).toBe(false);
  expect(cameOverNetwork(transportHeaders(new Headers(), '192.168.1.20'))).toBe(true);
  // Headers nobody marked, as a caller that skips the API hands on, are the network's.
  expect(cameOverNetwork(new Headers())).toBe(true);
  // Neither a mark the client named itself nor a real one it copied outlasts its own address.
  expect(cameOverNetwork(new Headers({ 'x-visor-loopback': '1' }))).toBe(true);
  expect(cameOverNetwork(transportHeaders(local, '192.168.1.20'))).toBe(true);
});
