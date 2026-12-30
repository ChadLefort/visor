import { expect, test } from 'bun:test';

import { createMemoryHistory } from '@tanstack/react-router';

import { stepRouterHistory } from './hooks';

test('stepRouterHistory stays inside Visor at index 0', () => {
  const history = createMemoryHistory({ initialEntries: ['/code'] });

  expect(stepRouterHistory(history, 'back')).toBe(false);

  history.push('/chat');
  expect(stepRouterHistory(history, 'back')).toBe(true);
  expect(history.location.pathname).toBe('/code');

  expect(stepRouterHistory(history, 'back')).toBe(false);
});

test('stepRouterHistory tracks forward reach', () => {
  const history = createMemoryHistory({ initialEntries: ['/code'] });

  expect(stepRouterHistory(history, 'forward')).toBe(false);

  history.push('/chat');
  expect(stepRouterHistory(history, 'forward')).toBe(false);

  expect(stepRouterHistory(history, 'back')).toBe(true);
  history.replace('/code?file=a.ts');
  expect(stepRouterHistory(history, 'forward')).toBe(true);
  expect(history.location.pathname).toBe('/chat');
  expect(stepRouterHistory(history, 'forward')).toBe(false);
});

test('stepRouterHistory drops forward reach when a new entry is pushed after going back', () => {
  const history = createMemoryHistory({ initialEntries: ['/'] });

  expect(stepRouterHistory(history, 'back')).toBe(false);

  for (const path of ['/a', '/b', '/c']) history.push(path);

  history.back();
  history.back();
  history.push('/d');

  expect(stepRouterHistory(history, 'forward')).toBe(false);
  expect(stepRouterHistory(history, 'back')).toBe(true);
  expect(history.location.pathname).toBe('/a');
  expect(stepRouterHistory(history, 'forward')).toBe(true);
  expect(history.location.pathname).toBe('/d');
  expect(stepRouterHistory(history, 'forward')).toBe(false);
});
