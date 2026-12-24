import { parsePatchFiles } from '@pierre/diffs';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { scrollHosted } from '~/web/phone-host/hosted-scroll';
import { useReviewDraft } from '~/web/shared/review/draft';

import { DiffBrowser } from './DiffBrowser';

const patch = Array.from({ length: 12 }, (_, index) =>
  [
    `diff --git a/src/file-${index}.spec.ts b/src/file-${index}.spec.ts`,
    `--- a/src/file-${index}.spec.ts`,
    `+++ b/src/file-${index}.spec.ts`,
    '@@ -1 +1 @@',
    '-const oldValue = 1;',
    '+const newValue = 2;',
    '',
  ].join('\n'),
).join('\n');

const files = parsePatchFiles(patch, { throwOnError: true }).flatMap((entry) => entry.files);
const client = new QueryClient();

const Fixture = () => {
  const review = useReviewDraft('layout-fixture');

  return (
    <main style={{ display: 'flex', flexDirection: 'column', height: '100dvh' }}>
      <DiffBrowser files={files} scope="working" review={review} ready />
    </main>
  );
};

Object.assign(window, { scrollHosted });

createRoot(document.getElementById('root')!).render(
  <PreferencesProvider>
    <QueryClientProvider client={client}>
      <Fixture />
    </QueryClientProvider>
  </PreferencesProvider>,
);
