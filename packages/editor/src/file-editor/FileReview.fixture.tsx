import { QueryClient } from '@tanstack/react-query';
import type { CodeChanges } from '@visor/shared/code/code';

import '@visor/ui/assets/styles/styles.css';

import { createTestEditorHost, FixturePreferences, renderEditorPage } from './editor-host.fixture';
import { FileReviewPage } from './FileReviewPage.fixture';

const listeners = new Set<(changes: CodeChanges) => void>();

const stream = new EventSource(
  `/api/code/changes?${new URLSearchParams({ folder: '/repo' }).toString()}`,
);

let changesHeard = 0;

Object.assign(window, { changesHeard: () => changesHeard });

stream.addEventListener('change', (event) => {
  const changes = JSON.parse(event.data) as CodeChanges;

  changesHeard += 1;

  for (const listener of listeners) {
    listener(changes);
  }
});

const editorHost = createTestEditorHost({
  watchDirectoryChanges: (_directory, listener) => {
    listeners.add(listener);

    return () => {
      listeners.delete(listener);
    };
  },
});

renderEditorPage(
  <FixturePreferences>
    <FileReviewPage client={new QueryClient()} host={editorHost} />
  </FixturePreferences>,
);
