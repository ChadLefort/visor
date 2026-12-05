import { expect, test } from 'bun:test';

import { createMemoryHistory } from '@tanstack/react-router';

import { stepRouterHistory } from './hooks';

const fakeBrowserHistory = (
  initialEntries: string[],
  initialIndex: number,
  extraBrowserEntries = 0,
) => {
  const base = createMemoryHistory({ initialEntries, initialIndex });
  const calls: string[] = [];

  return {
    calls,
    history: {
      get length() {
        return base.length + extraBrowserEntries;
      },
      get location() {
        return base.location;
      },
      canGoBack: () => base.canGoBack(),
      subscribe: base.subscribe,
      push: base.push,
      replace: base.replace,
      back: () => {
        calls.push('back');
        base.back();
      },
      forward: () => {
        calls.push('forward');
        base.forward();
      },
    },
  };
};

test('stepRouterHistory stays inside Visor at index 0 even when browser history has prior entries', () => {
  const { history, calls } = fakeBrowserHistory(['/code'], 0, 3);

  expect(stepRouterHistory(history, 'back')).toBe(false);
  expect(calls).toEqual([]);

  history.push('/chat');
  expect(stepRouterHistory(history, 'back')).toBe(true);
  expect(calls).toEqual(['back']);
  expect(history.location.pathname).toBe('/code');

  expect(stepRouterHistory(history, 'back')).toBe(false);
  expect(calls).toEqual(['back']);
});

test('stepRouterHistory tracks forward reach independently of window.history.length', () => {
  const { history, calls } = fakeBrowserHistory(['/code'], 0, 4);

  expect(stepRouterHistory(history, 'forward')).toBe(false);
  expect(calls).toEqual([]);

  history.push('/chat');
  expect(stepRouterHistory(history, 'forward')).toBe(false);
  expect(calls).toEqual([]);

  expect(stepRouterHistory(history, 'back')).toBe(true);
  history.replace('/code?file=a.ts');
  expect(stepRouterHistory(history, 'forward')).toBe(true);
  expect(history.location.pathname).toBe('/chat');
  expect(stepRouterHistory(history, 'forward')).toBe(false);
  expect(calls).toEqual(['back', 'forward']);
});

test('stepRouterHistory drops forward reach when a new entry is pushed after going back', () => {
  const { history } = fakeBrowserHistory(['/'], 0, 2);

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
