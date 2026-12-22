import { afterEach, expect, it } from 'bun:test';
import { lstat, readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { LOCAL_LAUNCH_PATH } from '@visor/shared/auth/backend-sign-in';
import { decodeHTML } from 'entities';

import { session } from '~/server/database/schema';

import { createLocalFixture } from '../local.fixture';
import { createBrowserHandoff } from './browser-handoff';
import { handleLocalLaunch, LOCAL_LAUNCH_COMPLETE_PATH } from './local-launch-route';

const cleanups: (() => Promise<void>)[] = [];

afterEach(async () => {
  for (const close of cleanups.splice(0).reverse()) await close();
});

const fixture = async () => {
  const f = await createLocalFixture();

  cleanups.push(f.close);

  return f;
};

it('allows opaque Origin only for a valid one-use form capability on the exact scoped POST route', async () => {
  const f = await fixture();
  const claim = await f.auth.issuePrivateClaim();

  const request = (patch: RequestInit = {}, path = LOCAL_LAUNCH_PATH) =>
    new Request(`${f.origin}${path}`, {
      method: 'POST',
      body: `claim=${claim.claim}`,
      ...patch,
      headers: {
        host: new URL(f.origin).host,
        origin: 'null',
        'content-type': 'application/x-www-form-urlencoded',
        ...Object.fromEntries(new Headers(patch.headers)),
      },
    });

  expect(
    await handleLocalLaunch(request({}, '/api/auth/sign-in'), f.auth, f.origin),
  ).toBeUndefined();
  expect(
    (await handleLocalLaunch(request({ method: 'GET', body: null }), f.auth, f.origin))?.status,
  ).toBe(405);
  expect(
    (
      await handleLocalLaunch(
        request({ headers: { origin: 'http://evil.invalid' } }),
        f.auth,
        f.origin,
      )
    )?.status,
  ).toBe(403);
  expect(
    (await handleLocalLaunch(request({ headers: { host: 'evil.invalid' } }), f.auth, f.origin))
      ?.status,
  ).toBe(403);
  expect(
    (await handleLocalLaunch(request({}, `${LOCAL_LAUNCH_PATH}?claim=forged`), f.auth, f.origin))
      ?.status,
  ).toBe(403);
  expect(f.store.db.select().from(session).all()).toHaveLength(0);

  const response = await handleLocalLaunch(request(), f.auth, f.origin);

  if (!response) throw new Error('Missing launch response.');

  expect(response.status).toBe(303);
  expect(response.headers.get('location')).toBe(`${f.origin}${LOCAL_LAUNCH_COMPLETE_PATH}`);
  expect(response.headers.get('location')).not.toContain(claim.claim);
  expect(await f.auth.session(f.cookieHeaders(response))).toMatchObject({
    owner: f.owner,
    authSource: 'trusted-local',
  });
  expect((await handleLocalLaunch(request(), f.auth, f.origin))?.status).toBe(401);
});

it('serves only a constant completion document for exact-host top-level navigations without creating a session', async () => {
  const f = await fixture();

  const request = (patch: RequestInit = {}, suffix = '') =>
    new Request(`${f.origin}${LOCAL_LAUNCH_COMPLETE_PATH}${suffix}`, {
      ...patch,
      headers: {
        host: new URL(f.origin).host,
        'sec-fetch-mode': 'navigate',
        'sec-fetch-dest': 'document',
        'sec-fetch-site': 'cross-site',
        ...Object.fromEntries(new Headers(patch.headers)),
      },
    });

  const response = await handleLocalLaunch(request(), f.auth);

  expect(response?.status).toBe(200);
  expect(await response?.text()).toContain('content="0;url=/"');
  expect(response?.headers.getSetCookie()).toEqual([]);
  expect(f.store.db.select().from(session).all()).toHaveLength(0);
  expect(
    (await handleLocalLaunch(request({ headers: { host: 'evil.invalid' } }), f.auth))?.status,
  ).toBe(403);
  expect(
    (await handleLocalLaunch(request({ headers: { 'sec-fetch-mode': 'cors' } }), f.auth))?.status,
  ).toBe(403);
  expect((await handleLocalLaunch(request({}, '?claim=forged'), f.auth))?.status).toBe(403);
  expect((await handleLocalLaunch(request({ method: 'POST' }), f.auth))?.status).toBe(405);
});

it('supports the native in-memory JSON claim without weakening other opaque or malformed requests', async () => {
  const f = await fixture();
  const claim = await f.auth.issuePrivateClaim();

  const request = (body: string, origin = f.origin) =>
    new Request(`${f.origin}${LOCAL_LAUNCH_PATH}`, {
      method: 'POST',
      headers: { host: new URL(f.origin).host, origin, 'content-type': 'application/json' },
      body,
    });

  expect(
    (
      await handleLocalLaunch(
        request(JSON.stringify({ claim: claim.claim }), 'null'),
        f.auth,
        f.origin,
      )
    )?.status,
  ).toBe(403);
  expect(
    (
      await handleLocalLaunch(
        request(JSON.stringify({ claim: claim.claim, ownerId: 'forged' })),
        f.auth,
        f.origin,
      )
    )?.status,
  ).toBe(401);
  expect((await handleLocalLaunch(request('x'.repeat(1025)), f.auth, f.origin))?.status).toBe(401);

  const response = await handleLocalLaunch(
    request(JSON.stringify({ claim: claim.claim })),
    f.auth,
    f.origin,
  );

  expect(response?.status).toBe(200);
  expect(await response?.json()).toEqual({ ok: true });
});

it("takes the Linux window's JSON claim with a null Origin only when the browser marks it same-origin", async () => {
  const f = await fixture();

  const request = async (site: string) =>
    handleLocalLaunch(
      new Request(`${f.origin}${LOCAL_LAUNCH_PATH}`, {
        method: 'POST',
        headers: {
          host: new URL(f.origin).host,
          origin: 'null',
          'sec-fetch-site': site,
          'content-type': 'application/json',
        },
        body: JSON.stringify({ claim: (await f.auth.issuePrivateClaim()).claim }),
      }),
      f.auth,
      f.origin,
    );

  for (const site of ['cross-site', 'same-site', 'none']) {
    expect((await request(site))?.status).toBe(403);
  }

  expect((await request('same-origin'))?.status).toBe(200);
});

it('writes an OS-private nonce-CSP form and external script, passing only a nonsecret file path to a fake opener', async () => {
  const f = await fixture();
  let path = '';
  let contents = '';
  let response: Response | undefined;

  const handoff = await createBrowserHandoff(f.auth, {
    uid: f.uid,
    directory: join(f.root, 'launches'),
    openFile: async (file) => {
      path = file;
      contents = await readFile(file, 'utf8');

      const claim = contents.match(/name="claim" value="([A-Za-z0-9_-]{64})"/)?.[1];

      if (!claim) throw new Error('Missing private form capability.');

      expect(path).not.toContain(claim);
      expect((await lstat(dirname(path))).mode & 0o077).toBe(0);
      expect((await lstat(path)).mode & 0o077).toBe(0);
      // Read as the browser does, with the CSP attribute's entities decoded.
      expect(decodeHTML(contents)).toContain("script-src 'nonce-");
      expect(contents).not.toContain('unsafe-inline');
      expect(contents).toMatch(/<script nonce="[^"]+" src="file:[^"]+"><\/script>/);
      expect(await readFile(join(dirname(path), 'launch.js'), 'utf8')).not.toContain(claim);
      response = await handleLocalLaunch(
        new Request(`${f.origin}${LOCAL_LAUNCH_PATH}`, {
          method: 'POST',
          headers: {
            host: new URL(f.origin).host,
            origin: 'null',
            'content-type': 'application/x-www-form-urlencoded',
          },
          body: `claim=${claim}`,
        }),
        f.auth,
        f.origin,
      );
    },
  });

  expect(response?.status).toBe(303);

  if (!response) throw new Error('Missing browser handoff response.');

  expect((await f.auth.session(f.cookieHeaders(response)))?.authSource).toBe('trusted-local');
  await handoff.dispose();
  await expect(lstat(path)).rejects.toThrow();
  expect(await readdir(join(f.root, 'launches'))).toEqual([]);
});

it('cleans failed opener handoffs', async () => {
  const f = await fixture();

  await expect(
    createBrowserHandoff(f.auth, {
      uid: f.uid,
      directory: join(f.root, 'launches'),
      openFile: async () => {
        throw new Error('fixture opener failure');
      },
    }),
  ).rejects.toThrow('fixture opener failure');
  expect(await readdir(join(f.root, 'launches'))).toEqual([]);
});
