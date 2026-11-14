import { afterEach, expect, it, mock, spyOn } from 'bun:test';

import { signIn, signOut } from './auth-client';

afterEach(() => {
  mock.restore();
});

it('signs in through the normalized same-origin username/password endpoint then reads the named session', async () => {
  const fetch = spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(Response.json({ ok: true }))
    .mockResolvedValueOnce(
      Response.json({
        authenticated: true,
        requiresAuth: true,
        owner: { id: 'fixture-owner', username: 'fixture.owner', name: 'Fixture Owner' },
      }),
    );

  expect(await signIn('fixture.owner', 'fixture-only-password')).toMatchObject({
    owner: { id: 'fixture-owner' },
  });
  expect(fetch).toHaveBeenNthCalledWith(
    1,
    '/api/auth/sign-in/username',
    expect.objectContaining({
      credentials: 'same-origin',
      body: JSON.stringify({ username: 'fixture.owner', password: 'fixture-only-password' }),
    }),
  );
  expect(fetch).toHaveBeenNthCalledWith(
    2,
    '/api/session',
    expect.objectContaining({ credentials: 'same-origin' }),
  );
});

it('surfaces a generic login failure and uses only the normalized sign-out endpoint', async () => {
  const fetch = spyOn(globalThis, 'fetch').mockResolvedValue(
    Response.json({ error: 'Invalid username or password.' }, { status: 401 }),
  );

  await expect(signIn('fixture.owner', 'fixture-only-wrong-password')).rejects.toThrow(
    'Invalid username or password',
  );
  fetch.mockResolvedValue(Response.json({ ok: true }));
  await signOut();
  expect(fetch).toHaveBeenCalledWith(
    '/api/auth/sign-out',
    expect.objectContaining({ method: 'POST', credentials: 'same-origin' }),
  );
});
