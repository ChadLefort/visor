/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { act, screen, waitFor } from '@testing-library/react';
import { renderComponent, testQueryClient } from '@visor/testing/render.fixture';

import { SESSION_KEY } from '~/web/data/query-keys';

import { ProfileFields } from './ProfileFields';

// A backend whose rename waits until the test lets it finish.
const slowBackend = () => {
  let saved = 'Ada';
  let renaming = false;
  let finish = () => {};

  const finished = new Promise<void>((resolve) => {
    finish = resolve;
  });

  const owner = () => ({ id: 'fixture-owner', username: 'fixture.owner', name: saved });

  const handleRequest = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/session') {
      return Response.json({ authenticated: true, requiresAuth: true, owner: owner() });
    }

    if (pathname !== '/api/profile') return undefined;

    const { name } = (await request.json()) as { name: string };

    renaming = true;
    await finished;
    saved = name;

    return Response.json({ owner: owner() });
  };

  return { handleRequest, finish, renaming: () => renaming };
};

it('holds the name still while it saves, so changing it back after can still be saved', async () => {
  const backend = slowBackend();
  const queryClient = testQueryClient();

  queryClient.setQueryData(SESSION_KEY, {
    authenticated: true,
    requiresAuth: true,
    owner: { id: 'fixture-owner', username: 'fixture.owner', name: 'Ada' },
  });

  const { user } = renderComponent(<ProfileFields />, {
    queryClient,
    handleRequest: backend.handleRequest,
  });

  const input = screen.getByRole<HTMLInputElement>('textbox', { name: 'Name' });
  const save = screen.getByRole<HTMLButtonElement>('button', { name: 'Save name' });

  const type = (text: string) =>
    user.type(input, text, { initialSelectionStart: 0, initialSelectionEnd: input.value.length });

  const field = () => ({
    value: input.value,
    readOnly: input.readOnly,
    focused: document.activeElement === input,
    canSave: !save.disabled,
  });

  try {
    expect(input.value).toBe('Ada');

    await type('Grace');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(backend.renaming()).toBe(true));
    await waitFor(() => expect(input.readOnly).toBe(true));

    await type('Ada');
    expect(field()).toEqual({ value: 'Grace', readOnly: true, focused: true, canSave: false });

    backend.finish();
    await waitFor(() => expect(input.readOnly).toBe(false));
    expect(field()).toMatchObject({ value: 'Grace', canSave: false });

    await type('Ada');
    expect(field()).toMatchObject({ value: 'Ada', canSave: true });
  } finally {
    backend.finish();
  }
});

it('asks for the photo only once the session says there is one, and not again once removed', async () => {
  const queryClient = testQueryClient();
  const asked: string[] = [];

  const session = {
    authenticated: true,
    requiresAuth: true,
    owner: { id: 'fixture-owner', username: 'fixture.owner', name: 'Ada' },
  };

  queryClient.setQueryData(SESSION_KEY, session);

  const { user } = renderComponent(<ProfileFields />, {
    queryClient,
    handleRequest: (request) => {
      const { pathname } = new URL(request.url);

      if (pathname === '/api/session') return Response.json(session);

      if (pathname !== '/api/profile/photo') return undefined;

      asked.push(request.method);

      if (request.method === 'DELETE') return Response.json({ ok: true });

      return new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
        headers: { 'Content-Type': 'image/png' },
      });
    },
  });

  const photo = () => document.querySelector('.profile-photo-preview img');

  await screen.findByRole('button', { name: 'Add a photo' });
  act(() => {
    queryClient.setQueryData(SESSION_KEY, { ...session, photoVersion: '1' });
  });
  await waitFor(() => expect(photo()).not.toBeNull());
  expect(asked).toEqual(['GET']);

  await user.click(screen.getByRole('button', { name: 'Remove' }));
  await screen.findByRole('button', { name: 'Add a photo' });
  expect(photo()).toBeNull();
  expect(asked).toEqual(['GET', 'DELETE']);
});
