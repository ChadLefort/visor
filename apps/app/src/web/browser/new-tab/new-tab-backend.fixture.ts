import cases from '@visor/shared/browser/new-tab.fixtures.json';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { settingsDashboardParts } from '@visor/shared/home/dashboard';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import type { SettingsValues } from '@visor/shared/settings/settings';

import { rememberAddress } from '~/web/browser/history';
import { settingsFixture } from '~/web/settings/fixtures.test-utils';
import { fakeSettings } from '~/web/settings/settings-server.fixture';

const { favorites, recents, sites } = cases.content;

export const visitPages = () => {
  for (const { url, title } of recents.toReversed()) rememberAddress(url, title);
};

export const newTabBackend = (chosen: Partial<SettingsValues> = {}, running = sites) => {
  const settings = fakeSettings({
    ...settingsFixture,
    settings: { ...settingsFixture.settings, browserFavorites: favorites, ...chosen },
  });

  const board = (): Dashboard => ({
    ...dashboard,
    ...settingsDashboardParts(settings.snapshot().settings),
  });

  let held: ReturnType<typeof Promise.withResolvers<void>> | undefined;

  return {
    settings,
    board,
    holdSites: () => {
      held = Promise.withResolvers();

      return held;
    },
    handleRequest: async (request: Request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/dashboard') return Response.json(board());

      if (pathname === '/api/sites') {
        await held?.promise;

        return Response.json({ sites: running });
      }

      return settings.handleRequest(request);
    },
  };
};
