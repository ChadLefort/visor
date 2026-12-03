import { useIsMutating, useQueryClient } from '@tanstack/react-query';
import { parseAppearance } from '@visor/shared/appearance/themes';
import type { Dashboard } from '@visor/shared/home/dashboard';
import { setKeybindings } from '@visor/ui/keys/keymap';
import { useState } from 'react';
import type { FC } from 'react';

import { useDashboard } from '~/web/data/dashboard';
import { DASHBOARD_KEY } from '~/web/data/query-keys';
import { DETAILS_LIMITS, useSidebarWidth } from '~/web/preferences/sidebar-widths';
import { useRunSpace } from '~/web/runs/side-panes/layout';
import { useSidebarLayout } from '~/web/shell/useSidebarLayout';
import { holdDockedSidebar } from '~/web/shell/workspace-elements';

import { SideSheet } from '../sheet/SideSheet';
import { NavigationSidebar } from './NavigationSidebar';
import { SidebarResize } from './SidebarResize';
import { useSidebarWidthSync } from './useSidebarWidthSync';

const AppearanceRefresh: FC = () => {
  const client = useQueryClient();
  const [refreshes, setRefreshes] = useState(0);

  return (
    <button
      type="button"
      id="refresh"
      data-refreshes={refreshes}
      onClick={async () => {
        const next = parseAppearance(
          await fetch('/fixture-appearance').then((response) => response.json()),
        );

        if (!next) throw new Error('Invalid fixture appearance');

        client.setQueryData<Dashboard>(DASHBOARD_KEY, (saved) =>
          saved ? { ...saved, appearance: next } : saved,
        );
        setRefreshes((value) => value + 1);
      }}
    >
      Refresh appearance
    </button>
  );
};

type FixtureSheetsProps = { zen: boolean };

const FixtureSheets: FC<FixtureSheetsProps> = ({ zen }) => {
  const { collapsed } = useSidebarLayout();

  return (
    <>
      <SideSheet side="left" title="Navigation" icon={null} availableOnDesktop={zen}>
        {() => (
          <aside className="sidebar" data-collapsed={collapsed}>
            <div className="sidebar-rail" />
            <div className="sidebar-work-list">Tickets</div>
          </aside>
        )}
      </SideSheet>
      <SideSheet side="right" title="Run details" icon={null} availableOnDesktop={zen}>
        {() => <div className="evidence-panel">Details</div>}
      </SideSheet>
    </>
  );
};

const FixtureNavigation: FC = () => {
  const { collapsed, toggle } = useSidebarLayout();

  return (
    <NavigationSidebar className="desktop-ticket-sidebar" ref={holdDockedSidebar}>
      <div className="sidebar" data-collapsed={collapsed}>
        <button type="button" id="collapse" onClick={toggle}>
          Collapse
        </button>
        <button type="button" onClick={() => setKeybindings({ 'resize.right': ['l', 'g r'] })}>
          Remap
        </button>
      </div>
    </NavigationSidebar>
  );
};

export const SidebarResizeHarness: FC = () => {
  useSidebarWidthSync();

  const saving = useIsMutating();
  const { data } = useDashboard();
  const navigation = useSidebarWidth('navigation');
  const details = useSidebarWidth('details');
  const [zen, setZen] = useState(false);
  const { observe, narrow } = useRunSpace();

  const widths = {
    '--navigation-width': `${navigation}px`,
    '--run-details-width': `${details}px`,
    ...DETAILS_LIMITS,
  };

  return (
    <div
      className={`app-shell${zen ? ' zen-mode' : ''}`}
      data-saving={saving}
      data-loaded={Boolean(data?.appearance)}
      style={{
        ...widths,
        display: 'flex',
        height: '100vh',
      }}
      data-app-shell
    >
      <FixtureNavigation />
      <div className="active-run" style={{ flex: 1, minWidth: 0 }}>
        <div
          className="run-workspace"
          ref={observe}
          data-details={narrow ? 'hidden' : undefined}
          style={{ display: 'grid', height: '100%' }}
        >
          <main>
            <button type="button" id="zen" onClick={() => setZen(!zen)}>
              Toggle zen
            </button>
            <AppearanceRefresh />
            <FixtureSheets zen={zen} />
            Conversation
          </main>
          <div className="desktop-run-details">
            <SidebarResize side="details" />
            Details
          </div>
        </div>
      </div>
    </div>
  );
};
