/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, screen } from '@testing-library/react';
import { setKeybindings } from '@visor/ui/keys/keymap';
import { useStore } from 'zustand';

import { setVimMode } from '~/web/keys/vim-mode.fixture';
import { preferences } from '~/web/preferences/store';
import { renderWebComponent } from '~/web/testing/render.fixture';

// The first of two files component-reset.test.ts runs in one process: it changes everything a
// component test can leave behind, and leaves its page rendered.
const VimState = () => <p>Vim {useStore(preferences, (state) => state.vim) ? 'on' : 'off'}</p>;

it('turns Vim on, binds a key and stores something', async () => {
  await renderWebComponent(<VimState />);
  act(() => {
    setVimMode(true);
    setKeybindings({ 'app.palette': ['Mod+Shift+9'] });
  });
  localStorage.setItem('reset-fixture', 'kept');

  expect(screen.getByText('Vim on')).toBeDefined();
  expect('mock' in fetch).toBe(true);
});
