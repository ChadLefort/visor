/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor, within } from '@testing-library/react';

import { renderSettings } from '../settings-page.fixture';
import { fakeSettings } from '../settings-server.fixture';
import { storage } from './storage.fixture';

const openStorage = async (kept: string[] = []) => {
  let view = storage;
  const sent: [string, unknown][] = [];
  const settings = fakeSettings();

  const page = await renderSettings('/settings/storage', async (request) => {
    const { pathname } = new URL(request.url);

    if (!pathname.startsWith('/api/storage')) return settings.handleRequest(request);

    if (request.method !== 'POST') return Response.json(view);

    sent.push([pathname, await request.json()]);
    view = {
      ...view,
      parts: view.parts.map((part) => (pathname.includes(part.id) ? { ...part, bytes: 0 } : part)),
    };

    return Response.json({ view, kept });
  });

  return { ...page, sent };
};

it('the bar names each part with its size and share', async () => {
  await openStorage();

  expect(
    (await screen.findByRole('img', { name: /Archived chats/ })).getAttribute('aria-label'),
  ).toBe(
    'Archived chats, 200 MB, 40%; Screenshots, 100 MB, 20%; Messages, 150 MB, 30%; Everything else, 50 MB, 10%',
  );
});

it('removing archived chats asks first, then leaves nothing to remove', async () => {
  const { user, sent } = await openStorage();

  await user.click(await screen.findByRole('button', { name: 'Remove archived' }));

  const asked = await screen.findByRole('alertdialog', { name: 'Remove 2 archived chats?' });

  expect(asked.textContent).toContain('It frees 200 MB. It says why.');
  expect(sent).toEqual([]);

  await user.click(within(asked).getByRole('button', { name: 'Remove archived' }));
  await waitFor(() =>
    expect(sent).toEqual([['/api/storage/archived/remove', { keys: ['chat-a', 'chat-b'] }]]),
  );
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Remove archived' })).toBeNull());
  expect(screen.getByRole('button', { name: 'Remove screenshots' })).toBeTruthy();
});

it('a chat that could not be removed says why', async () => {
  const { user } = await openStorage(['Fix the login: it has unsaved work.']);

  await user.click(await screen.findByRole('button', { name: 'Remove archived' }));

  const asked = await screen.findByRole('alertdialog');

  await user.click(within(asked).getByRole('button', { name: 'Remove archived' }));
  expect(await screen.findByText(/Fix the login: it has unsaved work\./)).toBeTruthy();
});
