import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  AUTO_THEME,
  backgroundOf,
  DEFAULT_APPEARANCE,
  parseAppearance,
  readablePalette,
  resolveTheme,
} from '@visor/shared/appearance/themes';
import type { Appearance, Scheme, Theme } from '@visor/shared/appearance/themes';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { call } from '@visor/ui/api';
import { keepTheme, paintTheme } from '@visor/ui/themes/cache';
import { autoThemeCss, themeCss } from '@visor/ui/themes/css';
import { setSyntaxTheme } from '@visor/ui/themes/syntax';
import { systemScheme, useSystemScheme } from '@visor/ui/themes/system-scheme';
import { hc } from 'hono/client';
import { createContext, use, useLayoutEffect } from 'react';

import type { AppearanceApp } from '~/server/appearance/route';
import { useDashboardPart } from '~/web/data/dashboard';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { updateDashboard } from '~/web/data/update-dashboard';
import { followThemeColor } from '~/web/pwa/theme-color';
import { desktopBridge } from '~/web/shared/desktop-bridge';
import { mutateWithRetry } from '~/web/shared/mutate-with-retry';

const api = hc<AppearanceApp>('/api');

export const previewTheme = (theme: Theme, css = themeCss(theme)) => {
  paintTheme(css);
  followThemeColor(theme.palette.sidebar);
  setSyntaxTheme({ theme: theme.syntax, themeType: theme.scheme });
};

export const drawAppearance = (appearance: Appearance, scheme: Scheme) => {
  const auto = appearance.theme === AUTO_THEME;
  const theme = resolveTheme(appearance, scheme);
  const css = auto ? autoThemeCss : themeCss(theme);
  const { bg, text, dim, accent, sidebar } = readablePalette(theme);
  const dots = backgroundOf(appearance) === 'dots';

  previewTheme(theme, css);
  keepTheme({
    css,
    syntax: auto ? undefined : theme.syntax,
    scheme: auto ? undefined : theme.scheme,
    dots,
  });
  desktopBridge()?.setLaunchColors?.({
    background: bg,
    text,
    dim,
    accent,
    sidebar,
    dots,
    ...(auto ? { auto } : {}),
  });
};

export const useAppearance = (): Appearance | undefined =>
  parseAppearance(useDashboardPart(({ appearance }) => appearance).data);

export const useTheme = () => {
  const appearance = useAppearance() ?? DEFAULT_APPEARANCE;

  return resolveTheme(appearance, useSystemScheme());
};

// oxlint-disable-next-line visor/comments
/** The iPhone app can draw in a theme of its own, which the pages it hosts take up over Visor's. */
export const ThemeChoice = createContext<string | undefined>(undefined);

export const useThemeSync = () => {
  const appearance = useAppearance();
  const chosen = use(ThemeChoice);
  const scheme = useSystemScheme();

  const signature = appearance
    ? JSON.stringify({ ...appearance, theme: chosen ?? appearance.theme })
    : '';

  useLayoutEffect(() => {
    const parsed = signature ? parseAppearance(JSON.parse(signature)) : undefined;

    if (parsed) drawAppearance(parsed, scheme);
  }, [signature, scheme]);
};

export const useSaveAppearance = () => {
  const client = useQueryClient();

  return useMutation({
    scope: { id: 'appearance' },
    mutationFn: (change: (appearance: Appearance) => Appearance) => {
      const saved = parseAppearance(client.getQueryData<Dashboard>(DASHBOARD_KEY)?.appearance);

      // Saving replaces every custom theme, so it waits until it knows which there are.
      if (!saved) throw new Error('Your themes are still loading. Try again in a moment.');

      return call(api.appearance.$post({ json: change(saved) }));
    },
    onSuccess: (appearance) => {
      drawAppearance(appearance, systemScheme());
      updateDashboard(client, (dashboard) => ({ ...dashboard, appearance }));
    },
  });
};

export const pickTheme = (save: ReturnType<typeof useSaveAppearance>, id: string) =>
  mutateWithRetry(
    save.mutate,
    (saved: Appearance) => ({ ...saved, theme: id }),
    "Couldn't change the theme",
  );
