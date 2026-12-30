import { QueryClient } from '@tanstack/react-query';

import '@visor/ui/assets/styles/styles.css';

import {
  createTestEditorHost,
  FixturePreferences,
  renderEditorPage,
} from '../file-editor/editor-host.fixture';
import { EditorTabsPage } from './EditorTabsPage.fixture';

renderEditorPage(
  <FixturePreferences>
    <EditorTabsPage client={new QueryClient()} host={createTestEditorHost()} />
  </FixturePreferences>,
);
