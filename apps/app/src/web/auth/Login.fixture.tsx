import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';

import { Login } from './Login';

import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

// The sign-in page on its own, as a phone or a desktop opens it.
const element = document.getElementById('root');

if (element) {
  const viewport = document.createElement('meta');

  viewport.name = 'viewport';
  viewport.content = 'width=device-width, initial-scale=1';
  document.head.append(viewport);

  createRoot(element).render(
    <PreferencesProvider>
      <QueryClientProvider client={new QueryClient()}>
        <Login />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
