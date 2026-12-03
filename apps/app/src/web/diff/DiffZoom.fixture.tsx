import { parsePatchFiles } from '@pierre/diffs';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Modal } from '@visor/ui/controls/controls';
import { Dialog, Heading, ModalOverlay } from 'react-aria-components';
import { createRoot } from 'react-dom/client';

import { PreferencesProvider } from '~/web/preferences/PreferencesProvider';

import '~/web/assets/styles/styles.css';
import '@visor/ui/assets/styles/tokens.css';
import '@visor/ui/assets/styles/components.css';

import { useVisualViewport } from '~/web/shared/layout/useVisualViewport';
import { useReviewDraft } from '~/web/shared/review/draft';

import { DiffBrowser } from './DiffBrowser';

const viewport = document.createElement('meta');

viewport.name = 'viewport';
viewport.content = 'width=device-width, initial-scale=1, viewport-fit=cover';
document.head.append(viewport);

const patch = Array.from({ length: 20 }, (_, file) =>
  [
    `diff --git a/src/file-${file}.ts b/src/file-${file}.ts`,
    `--- a/src/file-${file}.ts`,
    `+++ b/src/file-${file}.ts`,
    '@@ -1,300 +1,300 @@',
    ...Array.from(
      { length: 300 },
      (_, line) =>
        `-const previousValue${line} = "${'long fixture content '.repeat(6)}";\n+const currentValue${line} = "${'long fixture content '.repeat(6)}";`,
    ),
    '',
  ].join('\n'),
).join('\n');

const files = parsePatchFiles(patch, { throwOnError: true }).flatMap((entry) => entry.files);
const client = new QueryClient();

const Fixture = () => {
  const review = useReviewDraft('zoom-fixture');

  useVisualViewport();

  return (
    <ModalOverlay isOpen className="diff-overlay diff-overlay-expanded">
      <Modal className="diff-modal">
        <Dialog className="diff-dialog">
          <header className="diff-heading">
            <Heading slot="title">Changes</Heading>
          </header>
          <DiffBrowser files={files} scope="working" review={review} ready />
        </Dialog>
      </Modal>
    </ModalOverlay>
  );
};

const root = document.getElementById('root');

if (root) {
  createRoot(root).render(
    <PreferencesProvider>
      <QueryClientProvider client={client}>
        <Fixture />
      </QueryClientProvider>
    </PreferencesProvider>,
  );
}
