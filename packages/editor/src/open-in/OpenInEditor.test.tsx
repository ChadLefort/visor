/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import type { EditorSelection } from '@visor/shared/code/editor';
import { renderComponent, restoreAfterTest } from '@visor/testing/render.fixture';

import { OpenInEditor } from './OpenInEditor';

test('the web app offers no editor to open', () => {
  const { container } = renderComponent(<OpenInEditor folder="/fixture/project" />);

  expect(container.textContent).toBe('');
});

test('the desktop app opens the project in the editor the owner chose', async () => {
  const opened: EditorSelection[] = [];

  window.visorEditor = {
    home: location.origin,
    origins: [],
    preferences: async () => ({ editor: 'zed', hosts: [] }),
    installed: async () => ['zed'],
    save: async (preferences) => preferences,
    open: async (selection) => {
      opened.push(selection);
    },
  };
  restoreAfterTest(() => {
    delete window.visorEditor;
  });

  const { user, findByRole } = renderComponent(<OpenInEditor folder="/fixture/project" />);

  await user.click(await findByRole('button', { name: 'Open in Zed' }));
  expect(opened).toEqual([{ folder: '/fixture/project' }]);
});
