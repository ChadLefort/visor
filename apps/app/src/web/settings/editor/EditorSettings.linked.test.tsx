/** @vitest-environment happy-dom */
import { afterEach, expect, mock, test } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import { useEditorPreferences } from '@visor/editor/open-in/preferences';
import type { EditorBridge } from '@visor/shared/code/editor';
import { renderComponent } from '@visor/testing/render.fixture';
import type { FC } from 'react';

import { EditorSettings } from './EditorSettings';

type HarnessProps = { onPersisted: (outcome: string) => void };

const Harness: FC<HarnessProps> = ({ onPersisted }) => {
  const editor = useEditorPreferences();

  return (
    <>
      <EditorSettings editor={editor} saving={false} />
      <button type="button" onClick={() => editor.change({ editor: 'system', hosts: [] })}>
        Draft
      </button>
      <button
        type="button"
        onClick={async () => {
          try {
            await editor.persist();
            onPersisted('saved');
          } catch (error) {
            onPersisted(String(error));
          }
        }}
      >
        Persist
      </button>
      <output>{editor.dirty ? 'dirty' : 'clean'}</output>
    </>
  );
};

afterEach(() => {
  delete window.visorEditor;
});

test('a linked instance’s page shows the desktop’s editor read-only, and its draft never saves or blocks a save', async () => {
  const save = mock(async () => ({ editor: 'system' as const, hosts: [] }));
  const persisted = mock((outcome: string) => outcome);

  const bridge: EditorBridge = {
    home: 'https://home.test',
    origins: [location.origin],
    preferences: async () => ({ editor: 'vscode', hosts: [] }),
    installed: async () => ['system', 'vscode'],
    save,
    open: async () => {},
  };

  window.visorEditor = bridge;

  const { user } = renderComponent(<Harness onPersisted={persisted} />);

  expect(await screen.findByText('Change the editor from this computer’s own Visor.')).toBeTruthy();
  expect(screen.getAllByRole<HTMLInputElement>('radio').every((radio) => radio.disabled)).toBe(
    true,
  );

  await user.click(screen.getByRole('button', { name: 'Draft' }));
  expect(screen.getByText('clean')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: 'Persist' }));
  await waitFor(() => expect(persisted).toHaveBeenCalledWith('saved'));
  expect(save).not.toHaveBeenCalled();
});
