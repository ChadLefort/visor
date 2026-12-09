import { settingsDashboardParts } from '@visor/shared/home/dashboard';
import { sidebarLayout, viewOn, VIEWS, viewShown } from '@visor/shared/navigation/views';
import type { View, ViewId } from '@visor/shared/navigation/views';
import { useEffect } from 'react';

import { useDashboardPart } from '~/web/data/dashboard';
import { useInstalledTools } from '~/web/data/installed-tools';
import { showList, usePendingSettings } from '~/web/settings/setting-changes';
import { useSettings } from '~/web/settings/useSettings';
import { desktopBridge } from '~/web/shared/desktop-bridge';

type Sidebar = { order?: readonly string[]; off?: readonly string[] };

const useSidebar = (sidebar: Sidebar | undefined) => {
  const off = showList(sidebar?.off, 'sidebarOff', usePendingSettings());

  return sidebarLayout({ order: sidebar?.order, off });
};

const useSavedSidebar = (dashboard: Sidebar | undefined): Sidebar | undefined => {
  const settings = useSettings(false).data?.settings;

  return dashboard ?? (settings && settingsDashboardParts(settings).sidebar);
};

export const useViews = () => {
  const part = useDashboardPart(({ sidebar, jira }) => ({ sidebar, jira: jira.panel })).data;
  const gh = useInstalledTools()?.gh !== false;
  const jira = part?.jira !== false;
  const { order, off } = useSidebar(useSavedSidebar(part?.sidebar));

  return { order, off, gh, jira, shown: (view: View) => viewShown(view, { off, gh, jira }) };
};

export const useViewsOff = () =>
  useSidebar(useSavedSidebar(useDashboardPart(({ sidebar }) => sidebar).data)).off;

export const useViewOn = (id: ViewId) => viewOn(id, useViewsOff());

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
