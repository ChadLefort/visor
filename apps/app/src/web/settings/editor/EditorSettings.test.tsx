import { expect, test } from 'bun:test';

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useEditorPreferences } from '@visor/editor/open-in/preferences';
import type { EditorId } from '@visor/shared/code/editor';
import { renderToStaticMarkup } from 'react-dom/server';

import { EditorSettings } from './EditorSettings';

const EditorSection = () => <EditorSettings editor={useEditorPreferences()} saving={false} />;

test('the editor section keeps preferences on this computer, and Visor’s own editor needs no desktop app', () => {
  const client = new QueryClient();

  const html = renderToStaticMarkup(
    <QueryClientProvider client={client}>
      <EditorSection />
    </QueryClientProvider>,
  );

  expect(html).toContain('Saved on this computer only');
  expect(html).toContain('Edit files in Visor');
  expect(html).not.toContain('Finding installed editors');
  client.clear();
});

const withRemote = (editor: EditorId) =>
  ({
    native: { home: 'https://home.test', origins: ['https://remote.test'] },
    query: { error: null, isPending: false },
    value: { editor, hosts: [] },
    installed: ['system', 'vscode', 'herdr'],
    change: () => {},
  }) as unknown as ReturnType<typeof useEditorPreferences>;

test('each editor brings its own note and remote fields', () => {
  const client = new QueryClient();

  const html = (editor: EditorId) =>
    renderToStaticMarkup(
      <QueryClientProvider client={client}>
        <EditorSettings editor={withRemote(editor)} saving={false} />
      </QueryClientProvider>,
    );

  expect(html('system')).toContain('Projects open in Finder');
  expect(html('system')).not.toContain('Remote projects');
  expect(html('vscode')).toContain('SSH host for https://remote.test');
  expect(html('vscode')).toContain('Remote - SSH extension');
  expect(html('vscode')).not.toContain('Herdr machine');
  expect(html('herdr')).toContain('Herdr machine');
  expect(html('herdr')).not.toContain('Remote - SSH extension');
  client.clear();
});
