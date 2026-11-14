import {
  sidebarLayout,
  type View,
  type ViewId,
  viewOn,
  VIEWS,
  viewShown,
} from '@visor/shared/views';
import { useEffect } from 'react';

import { useDashboardPart } from '@/web/data/dashboard';
import { useInstalledTools } from '@/web/data/installed-tools';
import { showList, usePendingSettings } from '@/web/settings/setting-changes';
import { desktopBridge } from '@/web/shared/desktop-bridge';

type Sidebar = { order?: readonly string[]; off?: readonly string[] };

// The rail as saved, with Settings, Sidebar's switches on their way, so a view leaves at once.
const useSidebar = (sidebar: Sidebar | undefined) => {
  const off = showList(sidebar?.off, 'sidebarOff', usePendingSettings());

  return sidebarLayout({ order: sidebar?.order, off });
};

/**
 * The views offered here: on in Settings, Sidebar, with GitHub only where gh is installed and Jira
 * only with a token. The rail, palette, Mac menu and Needs you all ask this.
 */
export const useViews = () => {
  const part = useDashboardPart(({ sidebar, jira }) => ({ sidebar, jira: jira.panel })).data;
  const gh = useInstalledTools()?.gh !== false;
  const jira = Boolean(part?.jira);
  const { order, off } = useSidebar(part?.sidebar);

  return { order, off, gh, jira, shown: (view: View) => viewShown(view, { off, gh, jira }) };
};

// The views turned off in Settings, Sidebar, for the pages and cards that step aside with them.
export const useViewsOff = () => useSidebar(useDashboardPart(({ sidebar }) => sidebar).data).off;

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
