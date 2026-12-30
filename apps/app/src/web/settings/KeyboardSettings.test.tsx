/** @vitest-environment happy-dom */
import { expect, test } from 'bun:test';

import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { dashboard } from '@visor/shared/home/dashboard.fixture';
import { definition } from '@visor/shared/navigation/keybindings';
import type { Keybindings } from '@visor/shared/navigation/keybindings';

import { renderWebComponent } from '~/web/testing/render.fixture';

import { KeyboardSettings } from './KeyboardSettings';

const open = async (keybindings: Keybindings = {}) => {
  const saved: unknown[] = [];

  const view = await renderWebComponent(<KeyboardSettings />, {
    dashboard: { ...dashboard, keybindings },
    handleRequest: async (request) => {
      if (new URL(request.url).pathname !== '/api/keybindings') return undefined;

      const { bindings } = (await request.json()) as { bindings: unknown };

      saved.push(bindings);

      return Response.json(bindings);
    },
  });

  const row = (label: string) => {
    const found = screen.getByText(label, { exact: true }).closest('li');

    if (!found) throw new Error(`No row for ${label}`);

    return within(found);
  };

  return { ...view, saved, row };
};

test('the Mac app’s own pane actions show the keys they have there', async () => {
  const { row } = await open();

  const float = row('Move pane to its own window (Mac app)');

  expect(float.getByRole('button', { name: /^Change .+ for/ })).toBeTruthy();
  expect(float.queryByText('None')).toBeNull();
});

test('a key recorded for a pane off a Mac is one a Mac and the shells understand', async () => {
  const { user, row, saved } = await open();

  await user.click(row('Next pane').getByRole('button', { name: 'Add a key to Next pane' }));
  fireEvent.keyDown(await screen.findByRole('textbox', { name: 'New key for Next pane' }), {
    key: 'j',
    code: 'KeyJ',
    ctrlKey: true,
    shiftKey: true,
  });
  await waitFor(() => expect(saved).toHaveLength(1));
  expect(saved[0]).toEqual({ 'panes.next': expect.arrayContaining(['Mod+Shift+j']) });
});

test('taking back a key added on the web leaves the action as it was, the Mac app’s key too', async () => {
  const { user, row, saved } = await open();

  await user.click(row('Next pane').getByRole('button', { name: 'Add a key to Next pane' }));
  fireEvent.keyDown(await screen.findByRole('textbox', { name: 'New key for Next pane' }), {
    key: 'j',
    code: 'KeyJ',
    ctrlKey: true,
  });
  await waitFor(() => expect(saved).toHaveLength(1));
  expect(saved[0]).toHaveProperty(['panes.next']);

  await user.click(await row('Next pane').findByRole('button', { name: /^Remove/ }));
  await waitFor(() => expect(saved).toHaveLength(2));
  expect(saved[1]).toEqual({});
});

test('a key that starts another action’s two keys says so on both rows', async () => {
  const { row } = await open({ 'nav.down': ['g'] });
  const down = definition('nav.down').label;
  const first = definition('nav.first').label;

  expect(row(down).getByText(/^Also on /).textContent).toContain(first);
  expect(row(first).getByText(`Also on ${down}`)).toBeTruthy();
});
