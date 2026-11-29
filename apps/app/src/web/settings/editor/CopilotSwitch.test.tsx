/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { act, screen } from '@testing-library/react';
import { useEditorPreferences } from '@visor/editor/open-in/preferences';
import { editorSettings } from '@visor/editor/settings/store';
import { renderComponent } from '@visor/testing/render.fixture';

import { EditorSettings } from './EditorSettings';

const EditorSection = () => <EditorSettings editor={useEditorPreferences()} saving={false} />;

test('Settings, Editor has the Copilot switch, on the setting the palette command changes', async () => {
  editorSettings.setState({ inApp: true });

  const { user } = renderComponent(<EditorSection />);

  const copilot = () =>
    screen.getByRole<HTMLInputElement>('switch', { name: /Copilot suggestions/ });

  // On from the start, and it says what turning it on shares.
  expect(copilot().checked).toBe(true);
  expect(screen.getByText(/Copilot sends what you type to GitHub/)).toBeTruthy();

  await user.click(copilot());
  expect(editorSettings.getState().copilot).toBe(false);

  // The palette's Toggle Copilot suggestions writes the same field.
  act(() => editorSettings.setState({ copilot: true }));
  expect(copilot().checked).toBe(true);
});
