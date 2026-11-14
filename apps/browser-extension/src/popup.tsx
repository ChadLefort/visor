import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { resolveTheme } from '@visor/shared/appearance/themes';
import { themeCss } from '@visor/ui/themes/css';
import { createRoot } from 'react-dom/client';

import { CapturePopup } from './popup/CapturePopup';
import './popup/assets/styles.css';

// The paired backend doesn't share the owner's Appearance, so the popup follows the system's
// light or dark mode, drawing light mode in the built-in GitHub Light theme.
const followSystemScheme = () => {
  const light = window.matchMedia('(prefers-color-scheme: light)');
  const css = themeCss(resolveTheme({ theme: 'github-light', custom: [] }));
  const sheet = new CSSStyleSheet();
  const paint = () => sheet.replaceSync(light.matches ? css : '');

  paint();
  light.addEventListener('change', paint);
  document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
};

followSystemScheme();

const client = new QueryClient({
  defaultOptions: {
    queries: { retry: false, refetchOnWindowFocus: false },
    mutations: { retry: false },
  },
});

const root = document.getElementById('root');

if (!root) throw new Error('The extension popup root is missing.');

createRoot(root).render(
  <QueryClientProvider client={client}>
    <CapturePopup />
  </QueryClientProvider>,
);
