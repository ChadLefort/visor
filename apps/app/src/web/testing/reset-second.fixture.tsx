/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen } from '@testing-library/react';
import { keysFor } from '@visor/ui/keys/keymap';

import { preferences } from '~/web/preferences/store';
import { renderWebComponent } from '~/web/testing/render.fixture';

// The second file, after reset-first.fixture.tsx in the same process: nothing it did is left.
const VimState = () => <p>Vim {preferences.getState().vim ? 'on' : 'off'}</p>;

it('starts with Vim off, the default keys, empty storage and the real fetch', async () => {
  expect(preferences.getState().vim).toBe(false);
  expect(keysFor('app.palette')).not.toContain('Mod+Shift+9');
  expect(localStorage.length).toBe(0);
  expect('mock' in fetch).toBe(false);

  await renderWebComponent(<VimState />);

  expect(screen.getAllByText(/^Vim/).map((element) => element.textContent)).toEqual(['Vim off']);
});

it('unmounts after each test in this file too', async () => {
  await renderWebComponent(<VimState />);

  expect(screen.getAllByText(/^Vim/)).toHaveLength(1);
});
