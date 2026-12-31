import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';
import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/typography.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { generalTicket } from '@visor/shared/home/dashboard.fixture';
import { runShortcut } from '@visor/ui/commands/registry';
import { ContextMenuProvider } from '@visor/ui/context-menu/ContextMenu';
import { Toasts } from '@visor/ui/toasts/Toasts';
import { createRoot } from 'react-dom/client';

import { BrowserPane } from '~/web/browser/BrowserPane';
import { viewHandlers } from '~/web/browser/tabs';
import { syncDesktopBrowsers } from '~/web/browser/views';
import { defineFakeWebview } from '~/web/browser/webview.fixture';
import { SidePaneContext } from '~/web/runs/side-panes/layout';
import { useThemeSync } from '~/web/themes/apply';
import { VimKeys } from '~/web/vim/VimKeys.fixture';

import { visitPages } from './new-tab-backend.fixture';

const opened: string[] = [];

defineFakeWebview({
  load: (_, url) => {
    if (url.startsWith('http')) opened.push(url);
  },
  run: () => {},
});
Object.assign(window, { opened });
visitPages();

const count = Number(new URLSearchParams(location.search).get('pages'));

const pages = Array.from({ length: count }, (_, index) => ({
  id: `page-${index}`,
  url: `https://docs.aperture.test/chamber/${index}`,
  title: `Chamber ${index}`,
}));

const tabs = count ? pages : [{ id: 'tab', url: '', title: '' }];
const browser = { ...tabs[0], tabs, active: tabs[0].id };

const client = new QueryClient({
  defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
});

syncDesktopBrowsers([{ ...generalTicket, browser }], viewHandlers(client), [], undefined);

const WHOLE = { max: innerWidth, expanded: true };

window.addEventListener('keydown', (event) => {
  if (runShortcut(event)) event.preventDefault();
});

const Theme = () => {
  useThemeSync();

  return null;
};

const element = document.getElementById('root');

if (element) {
  Object.assign(element.style, { display: 'flex', height: '100vh' });
  createRoot(element).render(
    <QueryClientProvider client={client}>
      <PreferencesProvider>
        <ContextMenuProvider>
          <Theme />
          <VimKeys />
          <SidePaneContext value={{ workspace: element, panes: { browser: WHOLE } }}>
            <BrowserPane
              ticketKey={generalTicket.key}
              browser={browser}
              expanded
              onExpandedChange={() => {}}
            />
          </SidePaneContext>
          <Toasts />
        </ContextMenuProvider>
      </PreferencesProvider>
    </QueryClientProvider>,
  );
}
