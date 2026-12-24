import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { useReviewDraft } from '~/web/shared/review/draft';

import { DiffBrowser } from './DiffBrowser';
import { parsePatch } from './parse-patch';

const LINES = 40;

const body = Array.from({ length: LINES }, (_, line) =>
  [`-export const light${line} = lamp(40);`, `+export const light${line} = lamp(80);`].join('\n'),
).join('\n');

const files = parsePatch(
  Array.from({ length: 30 }, (_, index) =>
    [
      `diff --git a/src/chamber-${index}.ts b/src/chamber-${index}.ts`,
      `--- a/src/chamber-${index}.ts`,
      `+++ b/src/chamber-${index}.ts`,
      `@@ -1,${LINES} +1,${LINES} @@`,
      body,
      '',
    ].join('\n'),
  ).join(''),
);

const client = new QueryClient();

const Fixture = () => {
  const review = useReviewDraft('colors-fixture');

  return (
    <main style={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
      <DiffBrowser files={files} scope="working" review={review} ready />
    </main>
  );
};

createRoot(document.getElementById('root')!).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <Fixture />
    </QueryClientProvider>
  </PreferencesProvider>,
);
