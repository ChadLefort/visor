import { afterEach, expect, it, vi } from 'bun:test';
import { setImmediate } from 'node:timers';

import type { ThemeMode } from '@opentui/core';
import { testRender } from '@opentui/react/test-utils';
import { act, createElement, useEffect, useState } from 'react';

import { useThemeStore } from './appearance';
import type { AppearanceClient } from './appearance';
import { useThemeSync } from './useThemeSync';

const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) act(cleanup);

  vi.useRealTimers();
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

// oxlint-disable-next-line visor/comments -- fake timers must be installed before the mount-time cooldown
// The first read starts a cooldown as the hook mounts, so it mounts only once fake timers are in.
const sync = async (client: AppearanceClient) => {
  const gate: { open?: () => void } = {};

  const Sync = () => {
    useThemeSync(client);

    return null;
  };

  const Gate = () => {
    const [open, setOpen] = useState(false);

    useEffect(() => {
      gate.open = () => setOpen(true);
    }, []);

    return open ? createElement(Sync) : null;
  };

  const { renderer } = await testRender(createElement(Gate), { width: 1, height: 1 });
  let closed = false;

  const close = () => {
    if (closed) return;

    closed = true;
    renderer.destroy();
  };

  cleanups.push(close);
  vi.useFakeTimers();
  act(() => gate.open?.());

  return {
    focus: () => renderer.emit('focus'),
    turn: (mode: ThemeMode) => act(() => void renderer.emit('theme_mode', mode)),
    close: () => act(close),
  };
};

it('reads once more after focus that came while a read was still running', async () => {
  const theme = visor();
  const { focus } = await sync(theme.client);

  focus();
  focus();
  expect(theme.count()).toBe(1);

  vi.advanceTimersByTime(2500);
  await theme.finish();
  expect(theme.count()).toBe(2);
});

it('reads once the cooldown ends after focus that came during it, and not once closed', async () => {
  const theme = visor();
  const { focus, close } = await sync(theme.client);

  await theme.finish();

  vi.advanceTimersByTime(500);
  focus();
  focus();
  expect(theme.count()).toBe(1);

  vi.advanceTimersByTime(1500);
  expect(theme.count()).toBe(2);

  await theme.finish();
  vi.advanceTimersByTime(500);
  focus();
  close();
  vi.advanceTimersByTime(2000);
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
