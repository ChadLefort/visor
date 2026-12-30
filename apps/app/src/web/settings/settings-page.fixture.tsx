import { expect } from 'bun:test';

import { waitFor } from '@testing-library/react';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { VIEWS } from '@visor/shared/navigation/views';
import type { RenderOptions } from '@visor/testing/render.fixture';

import { fakeDesktopBridge } from '~/desktop/bridge.fixture';
import { renderWebComponent } from '~/web/testing/render.fixture';
import { useViews } from '~/web/views/useViews';

import {
  settingsDashboard,
  settingsQueryClient,
  SettingsRoot,
  settingsRoutes,
} from './Settings.fixture';

const SettingsWithViews = () => {
  const { shown } = useViews();

  return (
    <>
      <SettingsRoot />
      <output
        hidden
        data-shown-views={VIEWS.filter(shown)
          .map(({ id }) => id)
          .join(' ')}
      />
    </>
  );
};

export const renderSettings = async (
  at: string,
  handleRequest: RenderOptions['handleRequest'],
  dashboard: Dashboard = settingsDashboard,
  desktop?: Parameters<typeof fakeDesktopBridge>[0],
) => {
  const view = await renderWebComponent(<SettingsWithViews />, {
    route: at,
    routes: settingsRoutes,
    queryClient: settingsQueryClient(),
    dashboard,
    desktop: fakeDesktopBridge(desktop),
    handleRequest,
  });

  const path = () => view.router.state.location.pathname + view.router.state.location.searchStr;

  const element = <T extends Element = HTMLElement>(selector: string) => {
    const found = document.querySelector<T>(selector);

    if (!found) throw new Error(`Nothing matches ${selector}.`);

    return found;
  };

  const shownViews = () => element('[data-shown-views]').dataset.shownViews?.split(' ') ?? [];

  const byText = (selector: string, text: string) => {
    const found = [...document.querySelectorAll<HTMLElement>(selector)].find((each) =>
      each.textContent?.trim().startsWith(text),
    );

    if (!found) throw new Error(`No ${selector} reads ${text}.`);

    return found;
  };

  const clickText = async (selector: string, text: string) =>
    view.user.click(await waitFor(() => byText(selector, text)));

  const atPath = (pathname: string) =>
    waitFor(() => expect(view.router.state.location.pathname).toBe(pathname));

  return { ...view, shownViews, path, element, byText, clickText, atPath };
};
