import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState } from 'react';
import { createRoot } from 'react-dom/client';

import { PhoneHostContext } from '@/web/commands/phone-host';
import { PreferencesProvider } from '@/web/preferences/PreferencesProvider';

import '@/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import type { GitSide } from './git-api';
import { PhoneGitCommit, PhoneGitFile } from './PhoneGitPages';

const search = new URLSearchParams(location.search);
const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });

/** What the page told the app, as the iPhone's handler hears it. */
const told: unknown[] = [];

Object.assign(window, {
  told,
  webkit: {
    messageHandlers: { visorEditor: { postMessage: (message: unknown) => told.push(message) } },
  },
});

const FilePage = () => {
  const [side, setSide] = useState<GitSide>('unstaged');

  return (
    <PhoneGitFile target={{ key: 'TEST-431' }} path="index.html" side={side} onSide={setSide} />
  );
};

createRoot(document.getElementById('root')!).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <PhoneHostContext value>
        {search.get('page') === 'commit' ? (
          <PhoneGitCommit
            target={{ key: 'TEST-431' }}
            id="81458c876d2f68388097650e47fcf4f15fa402c5"
          />
        ) : (
          <FilePage />
        )}
      </PhoneHostContext>
    </QueryClientProvider>
  </PreferencesProvider>,
);
