import { QueryClient } from '@tanstack/react-query';

import '@visor/ui/assets/styles/styles.css';

import {
  createTestEditorHost,
  FixturePreferences,
  renderEditorPage,
} from '../file-editor/editor-host.fixture';
import { CodeSplitPage } from './CodeSplitPage.fixture';

renderEditorPage(
  <FixturePreferences enabled={new URLSearchParams(location.search).get('vim') !== 'off'}>
    <CodeSplitPage client={new QueryClient()} host={createTestEditorHost()} />
  </FixturePreferences>,
);
