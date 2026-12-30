import { QueryClient } from '@tanstack/react-query';

import '@visor/ui/assets/styles/styles.css';

import { createTestEditorHost, FixturePreferences, renderEditorPage } from './editor-host.fixture';
import { FileEditorPage } from './FileEditorPage.fixture';

renderEditorPage(
  <FixturePreferences enabled={new URLSearchParams(location.search).get('vim') !== 'off'}>
    <FileEditorPage client={new QueryClient()} host={createTestEditorHost()} />
  </FixturePreferences>,
);
