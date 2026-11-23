import { Navigate, Outlet, useParams } from '@tanstack/react-router';
import type { Session } from '@visor/shared/auth';
import { errorText } from '@visor/ui/api';
import { ErrorNotice } from '@visor/ui/ErrorNotice';
import { useIsMobile } from '@visor/ui/useIsMobile';
import { type FC, useState } from 'react';

import { AuthGate } from '@/web/auth/AuthGate';
import { NavigationSidebar } from '@/web/dashboard/resize/NavigationSidebar';
import { useSidebarWidthSync } from '@/web/dashboard/resize/useSidebarWidthSync';

import { SettingsDraft } from './SettingsDraft';
import { SettingsNav, SettingsResults } from './SettingsNav';
import { SettingsSkeleton } from './SettingsSkeleton';
import { useSettings } from './useSettings';
import { useVisibleSections } from './useVisibleSections';
import './assets/settings.css';

export const SettingsPage: FC = () => (
  <AuthGate>{(session) => <SettingsWorkspace session={session} />}</AuthGate>
);

type SettingsWorkspaceProps = { session: Session };

/**
 * The sections by group beside the open one. A phone shows one at a time: `/settings` is the list,
 * and a section opens over it with a way back.
 */
const SettingsWorkspace: FC<SettingsWorkspaceProps> = ({ session }) => {
  const settings = useSettings();
  const { sections } = useVisibleSections();
  const phone = useIsMobile();
  const open = useParams({ strict: false, select: (params) => params.section });
  const [query, setQuery] = useState('');
  const searching = Boolean(query.trim()) && !phone;

  useSidebarWidthSync();

  return (
    <div className="settings-page" data-open={open ? true : undefined}>
      <NavigationSidebar className="settings-sidebar">
        <SettingsNav
          sections={sections}
          values={settings.data?.settings}
          query={query}
          onQueryChange={setQuery}
          results={phone}
        />
      </NavigationSidebar>
      <main id="main-content" className="settings-main" tabIndex={-1}>
        {settings.error && (
          <ErrorNotice
            retry={() => {
              void settings.refetch();
            }}
          >
            {errorText(settings.error)}
          </ErrorNotice>
        )}
        {settings.isPending && (
          <SettingsSkeleton section={sections.find((section) => section.id === open)} />
        )}
        {settings.data && (
          <SettingsDraft
            key={session.owner?.id}
            snapshot={settings.data}
            session={session}
            onReload={() => {
              void settings.refetch();
            }}
            refreshing={settings.isFetching}
          >
            {searching && (
              <SettingsResults sections={sections} query={query} onOpen={() => setQuery('')} />
            )}
            {/* Kept while searching, so a theme being edited isn't lost to a look around. */}
            <div className="settings-outlet" hidden={searching}>
              <Outlet />
            </div>
          </SettingsDraft>
        )}
      </main>
    </div>
  );
};

/** `/settings`: the list on a phone, and the first section anywhere else. */
export const SettingsIndex: FC = () => {
  const phone = useIsMobile();
  const [first] = useVisibleSections().sections;

  if (phone || !first) return null;

  return (
    <Navigate
      to="/settings/$section"
      params={{ section: first.id }}
      search={(previous) => previous}
      replace
    />
  );
};
