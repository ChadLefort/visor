import { afterEach, beforeEach, expect, test } from 'bun:test';

import {
  addressHistory,
  browserHistory,
  matchingVisits,
  rememberAddress,
  typedAddress,
} from './history';

const store = new Map<string, string>();
const original = globalThis.localStorage;

beforeEach(() => {
  globalThis.localStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  } as Storage;
});

afterEach(() => {
  store.clear();
  browserHistory.clear();
  globalThis.localStorage = original;
});

test('keeps pages newest first, once each, and skips start pages', () => {
  rememberAddress('http://localhost:5173/', 'Storefront');
  rememberAddress('https://github.com/');
  rememberAddress('about:blank');
  rememberAddress('http://localhost:5173', '', 'http://localhost:5173/logo.svg');

  expect(addressHistory()).toEqual([
    {
      url: 'http://localhost:5173/',
      title: 'Storefront',
      favicon: 'http://localhost:5173/logo.svg',
    },
    { url: 'https://github.com/', title: '' },
  ]);
});

test('matches the typed text in the address or the title', () => {
  const visits = [
    { url: 'http://localhost:5173/', title: 'Storefront' },
    { url: 'https://github.com/', title: 'GitHub' },
  ];

  expect(matchingVisits(visits, 'store').map((visit) => visit.url)).toEqual([
    'http://localhost:5173/',
  ]);
  expect(matchingVisits(visits, '')).toHaveLength(2);
  expect(matchingVisits(visits, '', 'https://github.com').map((visit) => visit.title)).toEqual([
    'Storefront',
  ]);
});

test('a typed host and port opens over http, while real schemes stay as typed', () => {
  expect(typedAddress('localhost:3000')).toBe('http://localhost:3000');
  expect(typedAddress('localhost:3000/login?x=1')).toBe('http://localhost:3000/login?x=1');
  expect(typedAddress('example.com')).toBe('http://example.com');
  expect(typedAddress('https://example.com')).toBe('https://example.com');
  expect(typedAddress('about:blank')).toBe('about:blank');
});
