/** @vitest-environment happy-dom */
import { expect, it } from 'bun:test';

import { screen, waitFor } from '@testing-library/react';
import { renderComponent, testQueryClient } from '@visor/testing/render.fixture';

import { SESSION_KEY } from '~/web/data/query-keys';

import { ProfileFields } from './ProfileFields';

// A backend whose rename waits until the test lets it finish.
const slowBackend = () => {
  let saved = 'Ada';
  let renaming = false;
  let finish = () => {};
  const finished = new Promise<void>((resolve) => (finish = resolve));

  const owner = () => ({ id: 'fixture-owner', username: 'fixture.owner', name: saved });

  const handleRequest = async (request: Request) => {
    const { pathname } = new URL(request.url);

    if (pathname === '/api/profile/photo') return new Response(null, { status: 404 });

    if (pathname === '/api/session')
      return Response.json({ authenticated: true, requiresAuth: true, owner: owner() });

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

  // Replaces the whole name, as selecting it and typing over it does.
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
    // Enter in the field submits it.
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
