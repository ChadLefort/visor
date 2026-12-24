import type { ThemeMode } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { useEffect } from 'react';

import { refreshAppearance, useThemeStore } from './appearance';
import type { AppearanceClient } from './appearance';
import { useHex } from './colors';

// However often the terminal regains focus, Visor is asked at most this often.
const REFRESH_MS = 2000;

const throttledReads = (read: () => Promise<void>) => {
  let reading = false;
  let cooldown: ReturnType<typeof setTimeout> | undefined;
  let wanted = false;
  let stopped = false;

  const request = () => {
    if (stopped) return;

    if (reading || cooldown !== undefined) {
      wanted = true;

      return;
    }

    wanted = false;
    reading = true;
    cooldown = setTimeout(() => {
      cooldown = undefined;

      if (wanted) request();
    }, REFRESH_MS);
    void read().finally(() => {
      reading = false;

      if (wanted) request();
    });
  };

  const stop = () => {
    stopped = true;
    clearTimeout(cooldown);
  };

  return { request, stop };
};

export const useThemeSync = (client: AppearanceClient) => {
  const { panel } = useHex();
  const renderer = useRenderer();

  useEffect(() => {
    renderer.setBackgroundColor(panel);
  }, [renderer, panel]);

  useEffect(() => {
    const follow = (mode: ThemeMode) => useThemeStore.getState().follow(mode);

    if (renderer.themeMode) follow(renderer.themeMode);

    renderer.on('theme_mode', follow);

    return () => {
      renderer.off('theme_mode', follow);
    };
  }, [renderer]);

  useEffect(() => {
    const reads = throttledReads(() => refreshAppearance(client));

    reads.request();
    renderer.on('focus', reads.request);

    return () => {
      renderer.off('focus', reads.request);
      reads.stop();
    };
  }, [client, renderer]);
};
