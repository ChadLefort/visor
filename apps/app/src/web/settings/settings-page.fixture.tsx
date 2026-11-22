import { expect } from 'bun:test';

import { waitFor } from '@testing-library/react';
import type { Dashboard } from '@visor/shared/dashboard';
import type { RenderOptions } from '@visor/testing/render.fixture';

import type { DesktopBrowserBridge } from '@/desktop/interactions';
import { renderWebComponent } from '@/web/testing/render.fixture';

import {
  settingsDashboard,
  settingsDesktop,
  settingsQueryClient,
  SettingsRoot,
  settingsRoutes,
} from './Settings.fixture';

/**
 * Renders Settings at `at` as its fixture page does, under the app's root with the workspace beside
 * it, in a Mac window whose menus it records. `desktop` adds to that window's bridge.
 */
export const renderSettings = async (
  at: string,
  handleRequest: RenderOptions['handleRequest'],
  dashboard: Dashboard = settingsDashboard,
  desktop: Partial<DesktopBrowserBridge> = {},
) => {
  const { menu, bridge } = settingsDesktop();

  const view = await renderWebComponent(<SettingsRoot />, {
    route: at,
    routes: settingsRoutes,
    queryClient: settingsQueryClient(),
    dashboard,
    desktop: { ...bridge, ...desktop },
    handleRequest,
  });

  const path = () => view.router.state.location.pathname + view.router.state.location.searchStr;

  const element = <T extends Element = HTMLElement>(selector: string) => {
    const found = document.querySelector<T>(selector);

    if (!found) throw new Error(`Nothing matches ${selector}.`);

    return found;
  };

  // The first element under `selector` whose text starts with `text`, as a person reads it.
  const byText = (selector: string, text: string) => {
    const found = [...document.querySelectorAll<HTMLElement>(selector)].find((each) =>
      each.textContent?.trim().startsWith(text),
    );

    if (!found) throw new Error(`No ${selector} reads ${text}.`);

    return found;
  };

  // Waits for it to show, as the page renders after the event that brings it.
  const clickText = async (selector: string, text: string) =>
    view.user.click(await waitFor(() => byText(selector, text)));

  const atPath = (pathname: string) =>
    waitFor(() => expect(view.router.state.location.pathname).toBe(pathname));

  return { ...view, menu, path, element, byText, clickText, atPath };
};
