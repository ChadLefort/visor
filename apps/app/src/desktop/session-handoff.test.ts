import { expect, test } from 'bun:test';
import { runInNewContext } from 'node:vm';

import { createDesktopSessionDelivery, desktopSessionPreload } from './session-handoff';

const origin = 'http://127.0.0.1:54231';
const claim = 'a'.repeat(64);

const page = (url = origin, topFrame = true, own = url) => {
  const window: {
    top?: unknown;
    __durableLocalLaunch?: { ready: Promise<void>; complete: () => void; waited?: boolean };
  } = {};

  window.top = topFrame ? window : {};

  const calls: { path: string; options: RequestInit }[] = [];
  const scripts: string[] = [];
  const reloads = { count: 0 };

  const context = {
    window,
    self: { origin: own },
    location: {
      origin: url,
      reload: () => {
        reloads.count += 1;
      },
    },
    setTimeout,
    clearTimeout,
    AbortSignal,
    fetch: async (path: string, options: RequestInit) => {
      calls.push({ path, options });

      return Response.json({ ok: true });
    },
  };

  const run = (script: string) => {
    scripts.push(script);

    return runInNewContext(script, context);
  };

  return { window, calls, scripts, reloads, run };
};

const claimed = async () => ({ claim });

const unclaimed = async (): Promise<{ claim: string }> => {
  throw new Error('The backend is restarting.');
};

const deliver = (f: ReturnType<typeof page>, claimSession = claimed) =>
  createDesktopSessionDelivery({ origin, claimSession, execute: f.run })(`${origin}/`);

test('native preload contains no capability and HTTP redemption finishes before the session gate', async () => {
  const f = page();
  const preload = desktopSessionPreload(origin);

  expect(preload).not.toContain(claim);
  f.run(preload);
  let ready = false;

  const pending = f.window.__durableLocalLaunch?.ready.then(() => {
    ready = true;
  });

  await Promise.resolve();
  expect(ready).toBe(false);
  f.window.__durableLocalLaunch!.waited = true;
  await deliver(f);
  await pending;
  expect(ready).toBe(true);
  expect(f.reloads.count).toBe(0);
  expect(f.calls).toHaveLength(1);
  expect(f.calls[0]).toMatchObject({
    path: '/api/auth/local-launch',
    options: {
      method: 'POST',
      credentials: 'same-origin',
      redirect: 'error',
      body: JSON.stringify({ claim }),
    },
  });
});

test('a page that read its session before the window could hold it back reloads once signed in', async () => {
  const f = page();

  f.run(desktopSessionPreload(origin));
  await deliver(f);
  await f.window.__durableLocalLaunch?.ready;
  expect(f.reloads.count).toBe(1);

  const reloaded = page();

  reloaded.run(desktopSessionPreload(origin));
  await deliver(reloaded, unclaimed);
  await reloaded.window.__durableLocalLaunch?.ready;
  expect(reloaded.reloads.count).toBe(0);
});

test.each([
  [`${origin}.evil.invalid`, true],
  [origin, false],
])('native delivery refuses a different origin or child frame (%s, %s)', async (url, topFrame) => {
  const f = page(String(url), Boolean(topFrame));

  f.run(desktopSessionPreload(origin));
  await deliver(f);
  expect(f.window.__durableLocalLaunch).toBeUndefined();
  expect(f.calls).toEqual([]);
});

test('an opaque, sandboxed document at this address gets no session gate and no claim', async () => {
  const f = page(origin, true, 'null');

  f.run(desktopSessionPreload(origin));
  await deliver(f);
  expect(f.window.__durableLocalLaunch).toBeUndefined();
  expect(f.calls).toEqual([]);
});

test('only the first owned-view event consumes the pending claim; refresh and issuer failure finish without reissuing', async () => {
  const scripts: string[] = [];
  let claims = 0;

  const deliver = createDesktopSessionDelivery({
    origin,
    claimSession: async () => {
      claims += 1;

      return { claim };
    },
    execute: (script) => {
      scripts.push(script);
    },
  });

  await deliver('http://evil.invalid/');
  await deliver('not a URL');
  expect(claims).toBe(0);
  await deliver(`${origin}/`);
  await deliver(`${origin}/settings`);
  expect(claims).toBe(1);
  expect(scripts[0]).toContain(claim);
  expect(scripts[1]).not.toContain(claim);
  let attempts = 0;

  const failed = createDesktopSessionDelivery({
    origin,
    claimSession: async () => {
      attempts += 1;
      throw new Error('sensitive fixture failure');
    },
    execute: (script) => {
      scripts.push(script);
    },
  });

  await failed(`${origin}/`);
  await failed(`${origin}/`);
  expect(attempts).toBe(1);
  expect(scripts.join('')).not.toContain('sensitive fixture failure');
  expect(scripts.at(-1)).not.toContain('fetch(');
});

test('failed HTTP redemption still releases the password fallback and malformed claims are never executed', async () => {
  const f = page();

  f.run(desktopSessionPreload(origin));
  await deliver(f, unclaimed);
  await f.window.__durableLocalLaunch?.ready;
  expect(f.calls).toEqual([]);

  const malformed = page();

  malformed.run(desktopSessionPreload(origin));
  await deliver(malformed, async () => ({ claim: 'secret";alert(1)' }));
  await malformed.window.__durableLocalLaunch?.ready;
  expect(malformed.calls).toEqual([]);
  expect(malformed.scripts.join('')).not.toContain('secret');
});

test('the window tells only its own page when its launch intro began', () => {
  const own = page();
  const other = page('http://127.0.0.1:1');

  own.run(desktopSessionPreload(origin, 1_700_000_000_123.7));
  other.run(desktopSessionPreload(origin, 1_700_000_000_123));

  expect(Reflect.get(own.window, '__visorLaunchShown')).toBe(1_700_000_000_123);
  expect(Reflect.get(other.window, '__visorLaunchShown')).toBeUndefined();
  expect(desktopSessionPreload(origin)).not.toContain('__visorLaunchShown');
});
