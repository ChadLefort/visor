import { afterEach, expect, it, setSystemTime } from 'bun:test';
import { setImmediate } from 'node:timers';

import type { ThemeMode } from '@opentui/core';
import { testRender } from '@opentui/react/test-utils';
import { act, createElement } from 'react';

import { queryClient } from '../query-client';
import { useThemeStore } from './appearance';
import type { AppearanceClient } from './appearance';
import { useThemeSync } from './useThemeSync';

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) act(cleanup);

  queryClient.clear();
  setSystemTime();
});

const visor = () => {
  const finishers: (() => void)[] = [];

  const client: AppearanceClient = {
    read: () =>
      new Promise((resolve) => {
        finishers.push(() => resolve(undefined));
      }),
    choose: async () => {
      throw new Error('Nothing chooses a theme here.');
    },
  };

  return {
    client,
    count: () => finishers.length,
    finish: async () => {
      finishers.at(-1)?.();
      await new Promise<void>((resolve) => {
        setImmediate(resolve);
      });
    },
  };
};

const sync = async (client: AppearanceClient) => {
  const Sync = () => {
    useThemeSync(client);

    return null;
  };

  const { renderer } = await testRender(createElement(Sync), { width: 1, height: 1 });
  let closed = false;

  const close = () => {
    if (closed) return;

    closed = true;
    renderer.destroy();
  };

  cleanups.push(close);

  return {
    focus: () => renderer.emit('focus'),
    turn: (mode: ThemeMode) => act(() => void renderer.emit('theme_mode', mode)),
    close: () => act(close),
  };
};

it('reads on focus at most every two seconds, and not once closed', async () => {
  const theme = visor();
  const { focus, close } = await sync(theme.client);

  focus();
  expect(theme.count()).toBe(1);

  await theme.finish();
  focus();
  expect(theme.count()).toBe(1);

  setSystemTime(Date.now() + 2500);
  focus();
  expect(theme.count()).toBe(2);

  await theme.finish();
  close();
  setSystemTime(Date.now() + 2500);
  focus();
  expect(theme.count()).toBe(2);
});

it('takes up what the terminal says its background turned to, until it closes', async () => {
  const { turn, close } = await sync(visor().client);

  turn('light');
  expect(useThemeStore.getState().scheme).toBe('light');

  turn('dark');
  expect(useThemeStore.getState().scheme).toBe('dark');

  close();
  turn('light');
  expect(useThemeStore.getState().scheme).toBe('dark');
});
