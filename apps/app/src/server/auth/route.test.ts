import { afterEach, expect, it } from 'bun:test';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { createLocalFixture, fromThisMachine } from './local.fixture';
import { createAuthRoutes } from './route';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const fixture = async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  const { headers } = await f.login();

  const routes = createAuthRoutes(
    f.auth,
    async () => true,
    () => {},
  );

  const send = (path: string, body: object, method: 'POST' | 'PUT' = 'POST') =>
    routes.app.fetch(
      new Request(`${f.origin}${path}`, {
        method: method === 'PUT' ? 'PUT' : 'POST',
        headers: fromThisMachine({
          cookie: headers.get('cookie') ?? '',
          'content-type': 'application/json',
        }),
        body: JSON.stringify(body),
      }),
      { address: 'fixture-address' },
    );

  return { ...f, send };
};

it('validates names and photo bytes, while keeping the saved profile on invalid input', async () => {
  const f = await fixture();

  expect((await f.send('/api/profile', { name: 'River' })).status).toBe(200);
  expect((await f.send('/api/profile', { name: 'x'.repeat(101) })).status).toBe(400);
  expect(f.auth.owner.name).toBe('River');
  expect(
    (await f.send('/api/profile/photo', { photo: 'data:image/png;base64,YmFk' }, 'PUT')).status,
  ).toBe(400);
  expect(await f.auth.photo.read()).toBeUndefined();
});

it('reports profile storage failures without changing the saved name', async () => {
  const f = await fixture();

  f.store.connection.exec(
    "CREATE TRIGGER reject_rename BEFORE UPDATE ON durable_auth_user BEGIN SELECT RAISE(ABORT, 'private fixture failure'); END",
  );
  expect((await f.send('/api/profile', { name: 'River' })).status).toBe(500);
  expect(f.auth.owner.name).toBe('Fixture Owner');
  await mkdir(join(f.root, 'profile/owner-photo'));

  const response = await f.send(
    '/api/profile/photo',
    {
      photo: 'data:image/png;base64,iVBORw0KGgoAAAAN',
    },
    'PUT',
  );

  expect(response.status).toBe(500);
  expect(await response.text()).not.toContain(f.root);
});

it('keeps password storage failures separate from an incorrect current password', async () => {
  const f = await fixture();
  const local = await f.login();

  await f.auth.setPassword(local.headers, 'fixture-current-password');
  f.store.connection.exec(
    "CREATE TRIGGER reject_password BEFORE UPDATE ON durable_auth_account BEGIN SELECT RAISE(ABORT, 'private password failure'); END",
  );

  const response = await f.send('/api/auth/password/change', {
    currentPassword: 'fixture-current-password',
    newPassword: 'fixture-next-password',
  });

  expect(response.status).toBe(500);
  expect(await response.json()).toMatchObject({
    code: 'internal-error',
    error: 'Password could not be changed.',
  });
  await expect(
    f.auth.changePassword(local.headers, 'wrong-password', 'fixture-next-password'),
  ).rejects.toMatchObject({
    code: 'incorrect-password',
    cause: expect.objectContaining({ body: expect.objectContaining({ code: 'INVALID_PASSWORD' }) }),
  });
});
