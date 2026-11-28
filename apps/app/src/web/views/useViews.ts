import {
  sidebarLayout,
  type View,
  type ViewId,
  viewOn,
  VIEWS,
  viewShown,
} from '@visor/shared/views';
import { useEffect } from 'react';

import { useDashboardPart } from '~/web/data/dashboard';
import { useInstalledTools } from '~/web/data/installed-tools';
import { showList, usePendingSettings } from '~/web/settings/setting-changes';
import { useSettings } from '~/web/settings/useSettings';
import { desktopBridge } from '~/web/shared/desktop-bridge';

type Sidebar = { order?: readonly string[]; off?: readonly string[] };

// The rail as saved, with Settings, Sidebar's switches on their way, so a view leaves at once.
const useSidebar = (sidebar: Sidebar | undefined) => {
  const off = showList(sidebar?.off, 'sidebarOff', usePendingSettings());

  return sidebarLayout({ order: sidebar?.order, off });
};

// The rail as the dashboard has it, or until it lands, as the settings the app opened with say. It
// only reads them: the startup gate has.
const useSavedSidebar = (dashboard: Sidebar | undefined): Sidebar | undefined => {
  const settings = useSettings(false).data?.settings;

  return dashboard ?? (settings && { order: settings.sidebarOrder, off: settings.sidebarOff });
};

/**
 * The views offered here: on in Settings, Sidebar, with GitHub only where gh is installed and Jira
 * only with a token. The rail, palette, Mac menu and Needs you all ask this. Until the backend says,
 * GitHub and Jira count as there, as an owner who uses them has them, so the rail doesn't open a
 * gap for them when it finds out.
 */
export const useViews = () => {
  const part = useDashboardPart(({ sidebar, jira }) => ({ sidebar, jira: jira.panel })).data;
  const gh = useInstalledTools()?.gh !== false;
  const jira = part?.jira !== false;
  const { order, off } = useSidebar(useSavedSidebar(part?.sidebar));

  return { order, off, gh, jira, shown: (view: View) => viewShown(view, { off, gh, jira }) };
};

// The views turned off in Settings, Sidebar, for the pages and cards that step aside with them.
export const useViewsOff = () =>
  useSidebar(useSavedSidebar(useDashboardPart(({ sidebar }) => sidebar).data)).off;

export const useViewOn = (id: ViewId) => viewOn(id, useViewsOff());

// The Mac app's Go menu lists the views the page offers.
export const useMenuViews = () => {
  const { shown } = useViews();

  const signature = VIEWS.filter(shown)
    .map(({ id }) => id)
    .join(',');

  useEffect(() => {
    const ids = signature.split(',');

    desktopBridge()?.setMenuViews(VIEWS.flatMap(({ id }) => (ids.includes(id) ? [id] : [])));
  }, [signature]);
};
