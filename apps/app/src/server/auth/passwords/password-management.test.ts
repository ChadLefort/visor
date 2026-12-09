import { afterEach, expect, it } from 'bun:test';

import { createAuthRoutes } from '~/server/auth/route';
import { openOwnedStore } from '~/server/database/owned-store';
import type { OwnedStore } from '~/server/database/owned-store';
import { createMcpClientRows } from '~/server/mcp/client-rows';
import { createMcpTokens } from '~/server/mcp/tokens';

import { createLocalFixture, fromThisMachine } from '../local.fixture';
import { openProfileAuthentication } from '../service';
import { resetOwnerPassword } from './password-reset';

const cleanups: (() => Promise<void>)[] = [];
const oldPassword = 'fixture-previous-password';
const newPassword = 'fixture-replacement-password';

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const fixture = async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  return f;
};

type Fixture = Awaited<ReturnType<typeof createLocalFixture>>;

const passwordLogin = (f: Fixture, password: string) =>
  f.auth.signIn(new Headers({ origin: f.origin }), { username: f.owner.username, password });

const changeRequest = (f: Fixture, headers: Headers, data: unknown) =>
  new Request(`${f.origin}/api/auth/password/change`, {
    method: 'POST',
    headers: fromThisMachine({
      cookie: headers.get('cookie') ?? '',
      origin: f.origin,
      'content-type': 'application/json',
    }),
    body: JSON.stringify(data),
  });

it('checks the current password and signs out other password sessions while preserving local and current sessions', async () => {
  const f = await fixture();
  const local = await f.login();

  await f.auth.setPassword(local.headers, oldPassword);

  const current = f.cookieHeaders(await passwordLogin(f, oldPassword));
  const other = f.cookieHeaders(await passwordLogin(f, oldPassword));
  let closed = 0;

  const routes = createAuthRoutes({
    auth: f.auth,
    authenticated: async (request) => Boolean(await f.auth.session(request.headers)),
    closeStreams: () => {
      closed++;
    },
    signedOut: () => {},
    publicOrigins: async () => [],
  });

  const send = (headers: Headers, input: unknown) =>
    routes.app.fetch(changeRequest(f, headers, input), { address: 'fixture-address' });

  expect((await send(new Headers(), { currentPassword: oldPassword, newPassword }))?.status).toBe(
    401,
  );
  expect(
    (await send(current, { currentPassword: oldPassword, newPassword: 'short' }))?.status,
  ).toBe(400);
  expect((await send(current, { currentPassword: 'wrong-password', newPassword }))?.status).toBe(
    400,
  );
  expect((await f.auth.session(other))?.authSource).toBe('password');
  expect((await passwordLogin(f, oldPassword)).status).toBe(200);
  expect(closed).toBe(0);

  expect((await send(current, { currentPassword: oldPassword, newPassword }))?.status).toBe(200);
  expect(closed).toBe(1);
  expect((await f.auth.session(current))?.authSource).toBe('password');
  expect(await f.auth.session(other)).toBeNull();
  expect((await f.auth.session(local.headers))?.authSource).toBe('trusted-local');
  expect((await passwordLogin(f, oldPassword)).status).not.toBe(200);
  expect((await passwordLogin(f, newPassword)).status).toBe(200);
});

it('rolls back the password change if revoking the old sessions fails', async () => {
  const f = await fixture();
  const local = await f.login();

  await f.auth.setPassword(local.headers, oldPassword);

  const current = f.cookieHeaders(await passwordLogin(f, oldPassword));
  const other = f.cookieHeaders(await passwordLogin(f, oldPassword));

  f.store.connection.run(
    "CREATE TRIGGER reject_session_delete BEFORE DELETE ON durable_auth_session BEGIN SELECT RAISE(ABORT, 'fixture failure'); END",
  );
  await expect(f.auth.changePassword(current, oldPassword, newPassword)).rejects.toThrow();
  expect((await f.auth.session(other))?.authSource).toBe('password');
  expect((await passwordLogin(f, oldPassword)).status).toBe(200);
  expect((await passwordLogin(f, newPassword)).status).not.toBe(200);
});

it('limits current-password guesses for an authenticated session', async () => {
  const f = await fixture();
  const local = await f.login();

  await f.auth.setPassword(local.headers, oldPassword);

  const routes = createAuthRoutes({
    auth: f.auth,
    authenticated: async (request) => Boolean(await f.auth.session(request.headers)),
    closeStreams: () => {},
    signedOut: () => {},
    publicOrigins: async () => [],
  });

  const send = () =>
    routes.app.fetch(
      changeRequest(f, local.headers, { currentPassword: 'wrong-password', newPassword }),
      { address: 'fixture-address' },
    );

  for (let i = 0; i < 10; i++) expect((await send())?.status).toBe(400);

  expect((await send())?.status).toBe(429);
});

it('resets offline under the profile lock and keeps trusted-local sessions, not password sessions', async () => {
  const f = await fixture();
  const local = await f.login();

  await f.auth.setPassword(local.headers, oldPassword);

  const password = f.cookieHeaders(await passwordLogin(f, oldPassword));

  await expect(resetOwnerPassword(f.database, newPassword)).rejects.toThrow();
  await f.store.close();
  await expect(resetOwnerPassword(f.database, 'too-short')).rejects.toThrow();
  await resetOwnerPassword(f.database, newPassword);

  const store = await openOwnedStore({ database: f.database });
  const auth = await openProfileAuthentication(store, f.origin, { device: f.device });

  cleanups.push(async () => {
    auth.close();
    await store.close();
  });
  expect((await auth.session(local.headers))?.authSource).toBe('trusted-local');
  expect(await auth.session(password)).toBeNull();
  expect(
    (
      await auth.signIn(new Headers({ origin: f.origin }), {
        username: f.owner.username,
        password: oldPassword,
      })
    ).status,
  ).not.toBe(200);
  expect(
    (
      await auth.signIn(new Headers({ origin: f.origin }), {
        username: f.owner.username,
        password: newPassword,
      })
    ).status,
  ).toBe(200);
});

const mcpToken = async (store: OwnedStore) =>
  (
    await createMcpTokens(createMcpClientRows(store)).clients.create({
      name: 'Codex',
      tier: 'read',
    })
  ).token;

it("takes back every MCP client's token when the password changes or is reset offline", async () => {
  const f = await fixture();
  const local = await f.login();

  await f.auth.setPassword(local.headers, oldPassword);

  const current = f.cookieHeaders(await passwordLogin(f, oldPassword));
  const changed = await mcpToken(f.store);

  await f.auth.changePassword(current, oldPassword, newPassword);
  expect(await createMcpTokens(createMcpClientRows(f.store)).identify(changed)).toBeUndefined();

  await mcpToken(f.store);
  await f.store.close();
  await resetOwnerPassword(f.database, oldPassword);

  const store = await openOwnedStore({ database: f.database });

  cleanups.push(() => store.close());
  expect(await createMcpTokens(createMcpClientRows(store)).clients.list()).toEqual([]);
});

it('can set a first password offline without creating a second owner', async () => {
  const f = await fixture();
  const local = await f.login();

  await f.store.close();
  await resetOwnerPassword(f.database, newPassword);

  const store = await openOwnedStore({ database: f.database });
  const auth = await openProfileAuthentication(store, f.origin, { device: f.device });

  cleanups.push(async () => {
    auth.close();
    await store.close();
  });
  expect((await auth.session(local.headers))?.authSource).toBe('trusted-local');
  expect(
    (
      await auth.signIn(new Headers({ origin: f.origin }), {
        username: f.owner.username,
        password: newPassword,
      })
    ).status,
  ).toBe(200);
});
