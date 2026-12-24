/** @vitest-environment happy-dom */
import { afterEach, expect, mock, test } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';
import { useEditorPreferences } from '@visor/editor/open-in/preferences';
import { editorSettings } from '@visor/editor/settings/store';
import type { EditorId } from '@visor/shared/code/editor';
import { renderComponent } from '@visor/testing/render.fixture';
import type { FC } from 'react';

import { EditorSettings } from './EditorSettings';

const EditorSection = () => <EditorSettings editor={useEditorPreferences()} saving={false} />;

afterEach(() => {
  delete window.visorEditor;
});

test('Visor’s own editor needs no desktop app, and its settings are for all devices', () => {
  renderComponent(<EditorSection />);

  expect(screen.getByText('All devices.')).toBeTruthy();
  expect(screen.queryByText('This computer only.')).toBeNull();
  expect(screen.getByText(/Edit files in Visor/)).toBeTruthy();
  expect(screen.queryByText(/Finding installed editors/)).toBeNull();
});

const withRemote = (editor: EditorId) =>
  ({
    native: { home: 'https://home.test', origins: ['https://remote.test'] },
    query: { error: null, isPending: false },
    value: { editor, hosts: [] },
    installed: ['system', 'vscode', 'neovim'],
    editable: true,
    change: () => {},
  }) as unknown as ReturnType<typeof useEditorPreferences>;

test('each editor brings its own note and remote fields', () => {
  const page = (editor: EditorId) => {
    const { container, unmount } = renderComponent(
      <EditorSettings editor={withRemote(editor)} saving={false} />,
    );

    const text = container.textContent ?? '';

    unmount();

    return text;
  };

  expect(page('system')).toContain('This computer only.');
  expect(page('system')).toContain('Projects open in Finder');
  expect(page('system')).not.toContain('Remote projects');
  expect(page('vscode')).toContain('SSH host for https://remote.test');
  expect(page('vscode')).toContain('Remote - SSH extension');
  expect(page('neovim')).toContain('Multiplexer Links');
  expect(page('neovim')).not.toContain('SSH host for');
});

test('Settings, Editor has the Copilot switch, on the setting the palette command changes', async () => {
  editorSettings.setState({ inApp: true });

  const { user } = renderComponent(<EditorSection />);

  const copilot = () =>
    screen.getByRole<HTMLInputElement>('switch', { name: /Copilot suggestions/ });

  expect(copilot().checked).toBe(true);
  expect(screen.getByText(/Sends what you type to GitHub/)).toBeTruthy();

  await user.click(copilot());
  expect(editorSettings.getState().copilot).toBe(false);

  act(() => editorSettings.setState({ copilot: true }));
  expect(copilot().checked).toBe(true);
});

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

test('a linked instance’s page shows the desktop’s editor read-only, and its draft never saves or blocks a save', async () => {
  const save = mock(async () => ({ editor: 'system' as const, hosts: [] }));
  const persisted = mock((outcome: string) => outcome);

  const bridge: NonNullable<Window['visorEditor']> = {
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
