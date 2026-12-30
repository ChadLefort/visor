import type { ThemeMode } from '@opentui/core';
import { useRenderer } from '@opentui/react';
import { noop } from '@tanstack/react-query';
import { useEffect } from 'react';

import { queryClient } from '../query-client';
import { refreshAppearance, useThemeStore } from './appearance';
import type { AppearanceClient } from './appearance';
import { useHex } from './colors';

const APPEARANCE_KEY = ['appearance'] as const;

const REFRESH_MS = 2000;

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
    const read = () =>
      void queryClient
        .query({
          queryKey: APPEARANCE_KEY,
          queryFn: async () => {
            await refreshAppearance(client);

            return true;
          },
          staleTime: REFRESH_MS,
        })
        .catch(noop);

    read();
    renderer.on('focus', read);

    return () => {
      renderer.off('focus', read);
    };
  }, [client, renderer]);
};
