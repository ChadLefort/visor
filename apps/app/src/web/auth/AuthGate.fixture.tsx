import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { AUTH_ENDPOINTS } from '@visor/shared/auth/auth';
import { request } from '@visor/ui/api';
import type { FC } from 'react';
import { createRoot } from 'react-dom/client';
import * as z from 'zod/mini';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import { SETTINGS_KEY } from '~/web/settings/data';
import { settingsPath } from '~/web/settings/paths';

import { AuthGate } from './AuthGate';
import { STARTUP_READS } from './startup-reads';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

const App: FC = () => {
  const settings = useQuery({
    queryKey: SETTINGS_KEY,
    queryFn: () => request(settingsPath, z.object({ revision: z.int() })),
    retry: false,
  });

  if (settings.error) return <p role="alert">{settings.error.message}</p>;

  return settings.data ? <h1>Revision {settings.data.revision}</h1> : null;
};

const preloaded = (href: string) =>
  new Promise<void>((resolve) => {
    const link = document.createElement('link');

    Object.assign(link, { rel: 'preload', href, as: 'fetch', crossOrigin: 'anonymous' });
    link.addEventListener('load', () => resolve());
    link.addEventListener('error', () => resolve());
    document.head.append(link);
  });

const element = document.getElementById('root');

if (element) {
  await Promise.all(STARTUP_READS.map(preloaded));

  if (new URLSearchParams(location.search).has('launch')) {
    const ready = fetch(AUTH_ENDPOINTS.localLaunch, { method: 'POST' }).then(() => {});

    window.__durableLocalLaunch = { ready };
  }

  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={new QueryClient()}>
        <AuthGate>{() => <App />}</AuthGate>
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
