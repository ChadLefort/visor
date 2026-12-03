import { expect, test } from 'bun:test';

import {
  encodeExtensionCode,
  EXTENSION_DELIVERY_ERRORS,
} from '@visor/shared/browser/browser-extension';

import { chromeFixture } from '../testing/chrome.fixture';
import { createWorker } from '../worker';
import { createAuthority } from './authority';
import { createBackend } from './backend';

const connect = (receiverId: string) => ({
  action: 'connect',
  tabId: 1,
  origin: 'http://localhost:3141',
  key: 'chat:1',
  receiverId,
});

const connected = async () => {
  const f = chromeFixture();
  const worker = createWorker(f.api, f.fetcher);

  worker.register();
  expect((await worker.handle(connect(f.receiverId), f.popup)).ok).toBe(true);

  return { ...f, worker };
};

test('pairing stores only a restricted capability in trusted local storage and never returns its token', async () => {
  const f = chromeFixture();

  delete f.local['visor-backend-pairing'];

  const worker = createWorker(f.api, f.fetcher);

  expect(await worker.handle({ action: 'pair-status' }, f.popup)).toEqual({
    ok: true,
    pairing: null,
  });

  const response = await worker.handle({ action: 'pair', code: f.code }, f.popup);

  expect(response).toMatchObject({
    ok: true,
    pairing: { origin: 'http://localhost:3141', name: 'Local Visor' },
  });
  expect(JSON.stringify(response)).not.toContain(f.token);
  expect(JSON.stringify(response)).not.toContain(f.code);
  expect(f.state.trustedStorage).toBe(true);
  expect(f.local['visor-backend-pairing']).toMatchObject({
    token: f.token,
    origin: 'http://localhost:3141',
    name: 'Local Visor',
  });
  expect(f.fetches[0]?.url.href).toBe('http://localhost:3141/api/browser-extension/client/redeem');

  for (const { init } of f.fetches) {
    expect(init).toMatchObject({ credentials: 'omit', redirect: 'error', cache: 'no-store' });
  }

  expect(new Headers(f.fetches[0]?.init?.headers).has('Authorization')).toBe(false);
  expect(await worker.handle({ action: 'forget' }, f.popup)).toEqual({ ok: true, pairing: null });
  expect(f.local).toEqual({});
});

test('pairing rejects malformed codes and denied host access before any network request', async () => {
  const f = chromeFixture();
  const worker = createWorker(f.api, f.fetcher);

  for (const code of [
    '',
    'not a code',
    `visor-extension:${btoa(JSON.stringify({ version: 1, origin: 'https://*.test', claim: 's'.repeat(43) }))}`,
  ]) {
    expect((await worker.handle({ action: 'pair', code }, f.popup)).ok).toBe(false);
  }

  f.state.granted = false;
  expect((await worker.handle({ action: 'pair', code: f.code }, f.popup)).ok).toBe(false);
  expect(f.fetches).toHaveLength(0);
});

test('redemption uses the exact code origin, never a previously paired port', async () => {
  const f = chromeFixture();
  const worker = createWorker(f.api, f.fetcher);
  const code = encodeExtensionCode({ origin: 'http://localhost:9999', claim: 's'.repeat(43) });

  f.state.onFetch = async () =>
    Response.json({ id: crypto.randomUUID(), token: f.token, origin: 'http://localhost:3141' });
  expect((await worker.handle({ action: 'pair', code }, f.popup)).ok).toBe(false);
  expect(f.fetches).toHaveLength(1);
  expect(f.fetches[0]?.url.origin).toBe('http://localhost:9999');
  expect(f.local).toEqual({});
});

test.each([401, 403])('backend %s revokes pairing, bindings and pending picker', async (status) => {
  const f = await connected();

  await f.worker.handle({ action: 'pick', tabId: 1 }, f.popup);
  f.state.onFetch = async () => Response.json({ error: f.token }, { status });

  const result = await f.worker.handle({ action: 'instances' }, f.popup);

  expect(result).toEqual({
    ok: false,
    error:
      'Visor access expired or was revoked. Generate a new connection code in Visor Settings › Browser extension.',
  });
  expect(JSON.stringify(result)).not.toContain(f.token);
  expect(await f.worker.handle({ action: 'pair-status' }, f.popup)).toEqual({
    ok: true,
    pairing: null,
  });
  expect(await f.worker.handle({ action: 'status', tabId: 1 }, f.popup)).toMatchObject({
    ok: true,
    state: { binding: null, picking: false },
  });
  expect(f.stored).toEqual({});
  expect(f.local).toEqual({});
  expect(f.state.cancelCount).toBe(1);
});

test.each(['malformed JSON', 'wrong schema', 'oversized', 'network', 'redirect'])(
  'transport contains %s failures without leaking body, token or code',
  async (failure) => {
    const f = chromeFixture();
    const worker = createWorker(f.api, f.fetcher);

    f.state.onFetch = async () => {
      if (failure === 'network' || failure === 'redirect') {
        throw new TypeError(`${f.token} ${f.code}`);
      }

      if (failure === 'malformed JSON') return new Response(f.token);

      if (failure === 'oversized') return new Response('x'.repeat(1_048_577));

      return Response.json({ token: f.token });
    };

    const result = await worker.handle({ action: 'instances' }, f.popup);

    expect(result.ok).toBe(false);
    expect(JSON.stringify(result)).not.toContain(f.token);
    expect(JSON.stringify(result)).not.toContain(f.code);

    if (!result.ok) expect(result.error.length).toBeLessThanOrEqual(300);
  },
);

test.each([
  [409, 'full'],
  [503, 'receiverMissing'],
  [503, 'receiverExpired'],
  [503, 'receiverClosed'],
  [503, 'timeout'],
] as const)('capture preserves an allowlisted %s message: %s', async (status, code) => {
  const f = await connected();

  f.state.onFetch = async (url) =>
    url.pathname.endsWith('/captures')
      ? Response.json({ error: EXTENSION_DELIVERY_ERRORS[code] }, { status })
      : undefined;
  expect(await f.worker.handle({ action: 'capture', tabId: 1 }, f.popup)).toEqual({
    ok: false,
    error: EXTENSION_DELIVERY_ERRORS[code],
  });
  expect(f.fetches.every(({ url }) => url.origin === 'http://localhost:3141')).toBe(true);
});

test.each(
  [409, 503].flatMap((status) =>
    [
      'HTML',
      'wrong content type',
      'malformed JSON',
      'wrong schema',
      'long message',
      'oversized body',
      'capability echo',
      'unknown message',
      'wrong status',
      'extra fields',
    ].map((failure) => [status, failure] as const),
  ),
)('capture falls back safely for %s with %s', async (status, failure) => {
  const f = await connected();

  const fallback =
    'Visor could not accept the capture. Open the conversation in the desktop app and try again.';

  f.state.onFetch = async (url) => {
    if (!url.pathname.endsWith('/captures')) return undefined;

    if (failure === 'HTML') {
      return new Response(`<html>${f.token}</html>`, {
        status,
        headers: { 'content-type': 'text/html' },
      });
    }

    if (failure === 'wrong content type') {
      return new Response(JSON.stringify({ code: 'full' }), {
        status,
        headers: { 'content-type': 'text/html' },
      });
    }

    if (failure === 'malformed JSON') {
      return new Response('{', { status, headers: { 'content-type': 'application/json' } });
    }

    if (failure === 'wrong schema') return Response.json({ error: 42 }, { status });

    if (failure === 'long message') return Response.json({ error: 'x'.repeat(301) }, { status });

    if (failure === 'oversized body') {
      return new Response(' '.repeat(4096) + JSON.stringify({ code: 'full' }), {
        status,
        headers: { 'content-type': 'application/json' },
      });
    }

    if (failure === 'unknown message') {
      return Response.json({ error: 'An arbitrary backend message' }, { status });
    }

    if (failure === 'wrong status') {
      return Response.json(
        {
          code: status === 409 ? 'receiverMissing' : 'full',
        },
        { status },
      );
    }

    if (failure === 'extra fields') return Response.json({ code: 'full', status: 409 }, { status });

    return Response.json({ error: `Capability: ${f.token}` }, { status });
  };

  const result = await f.worker.handle({ action: 'capture', tabId: 1 }, f.popup);

  expect(result).toEqual({ ok: false, error: fallback });
  expect(JSON.stringify(result)).not.toContain(f.token);
  expect(JSON.stringify(result)).not.toContain(f.code);
});

test.each([409, 503])(
  'conversation discovery reports a list failure for %s without leaking backend details or revoking pairing',
  async (status) => {
    const f = chromeFixture();
    const worker = createWorker(f.api, f.fetcher);

    for (const error of [f.token, EXTENSION_DELIVERY_ERRORS.receiverMissing]) {
      f.state.onFetch = async () => Response.json({ error }, { status });

      expect(
        await worker.handle({ action: 'discover', origin: 'https://tower.example' }, f.popup),
      ).toEqual({
        ok: false,
        error:
          'Visor could not load conversations from the selected instance. Check its connection in Visor Settings and try again.',
      });
    }

    expect(f.fetches).toHaveLength(2);
    expect(f.fetches.every(({ url }) => url.origin === 'http://localhost:3141')).toBe(true);
    expect(f.local['visor-backend-pairing']).toMatchObject({ token: f.token });
  },
);

test.each([409, 503])(
  'instance discovery does not report a capture failure for %s',
  async (status) => {
    const f = chromeFixture();
    const worker = createWorker(f.api, f.fetcher);

    f.state.onFetch = async () => Response.json({ error: f.token }, { status });

    expect(await worker.handle({ action: 'instances' }, f.popup)).toEqual({
      ok: false,
      error: 'Visor could not complete the request. Check the desktop app and try again.',
    });
    expect(f.fetches).toHaveLength(1);
    expect(f.local['visor-backend-pairing']).toMatchObject({ token: f.token });
  },
);

test('capture IDs are UUIDs, delivery requires matching acknowledgment, and transport never retries', async () => {
  const f = await connected();

  f.state.onFetch = async (url) =>
    url.pathname.endsWith('/captures')
      ? Response.json({ id: crypto.randomUUID(), delivered: true })
      : undefined;
  expect((await f.worker.handle({ action: 'capture', tabId: 1 }, f.popup)).ok).toBe(false);

  const calls = f.fetches.filter(({ url }) => url.pathname.endsWith('/captures'));

  const body = calls[0]?.init?.body;

  expect(calls).toHaveLength(1);
  expect(JSON.parse(typeof body === 'string' ? body : '').id).toMatch(
    /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/,
  );
});

test.each(['none', 'multiple'])(
  'connecting with %s desktop receivers rejects an unavailable explicit destination',
  async (receivers) => {
    const f = chromeFixture();
    const worker = createWorker(f.api, f.fetcher);

    f.state.receivers =
      receivers === 'none'
        ? []
        : [...f.state.receivers, { id: crypto.randomUUID(), name: 'Other desktop' }];
    expect((await worker.handle(connect(crypto.randomUUID()), f.popup)).ok).toBe(false);
  },
);

test('an unrelated source disconnect does not invalidate this source capture', async () => {
  const f = await connected();

  f.state.onScreenshot = () => {
    void f.worker.handle({ action: 'disconnect', tabId: 3 }, f.popup);
  };
  expect((await f.worker.handle({ action: 'capture', tabId: 1 }, f.popup)).ok).toBe(true);
});

test('forget aborts an in-flight backend request without retaining its capability', async () => {
  const f = chromeFixture();
  const backend = createBackend(f.api, createAuthority(), f.fetcher);
  let reached = () => {};

  const paused = new Promise<void>((resolve) => {
    reached = resolve;
  });

  f.state.onFetch = async (url, init) =>
    url.pathname.endsWith('/disconnect')
      ? Response.json({ revoked: true })
      : new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => reject(new Error('aborted')), {
            once: true,
          });
          reached();
        });

  const request = backend.instances();

  const outcome = request.then(
    () => false,
    () => true,
  );

  await paused;
  await backend.forget();
  expect(await outcome).toBe(true);
  expect(await backend.current()).toBeNull();
  expect(f.local).toEqual({});
});

test('failed local persistence does not leave an active in-memory pairing', async () => {
  const f = chromeFixture();
  const worker = createWorker(f.api, f.fetcher);

  f.api.storage.local.set = async () => {
    throw new Error('Storage unavailable');
  };
  expect((await worker.handle({ action: 'pair', code: f.code }, f.popup)).ok).toBe(false);
  expect(await worker.handle({ action: 'pair-status' }, f.popup)).toEqual({
    ok: true,
    pairing: null,
  });
  expect(f.local).toEqual({});
});

test('the latest pair command wins even while initial local invalidation is pending', async () => {
  const f = chromeFixture();
  const worker = createWorker(f.api, f.fetcher);
  const newer = encodeExtensionCode({ origin: 'http://localhost:3141', claim: 'n'.repeat(43) });
  const first = worker.handle({ action: 'pair', code: f.code }, f.popup);
  const second = worker.handle({ action: 'pair', code: newer }, f.popup);

  expect((await first).ok).toBe(false);
  expect((await second).ok).toBe(true);
  expect(f.fetches.filter(({ url }) => url.pathname.endsWith('/redeem'))).toHaveLength(1);
});

test('forget clears local state even when server revocation is offline', async () => {
  const f = await connected();

  f.state.onFetch = async () => {
    throw new TypeError('offline');
  };

  const result = await f.worker.handle({ action: 'forget' }, f.popup);

  expect(result).toMatchObject({ ok: false });

  if (!result.ok) {
    expect(result.error).toContain('Disconnected here, but Visor couldn’t revoke access');
  }

  expect(await f.worker.handle({ action: 'pair-status' }, f.popup)).toEqual({
    ok: true,
    pairing: null,
  });
  expect(f.local).toEqual({});
  expect(f.stored).toEqual({});
});

test('disconnect aborts the pending desktop acknowledgment request', async () => {
  const f = await connected();
  let reached = () => {};

  const paused = new Promise<void>((resolve) => {
    reached = resolve;
  });

  let aborted = false;

  f.state.onFetch = async (url, init) => {
    if (!url.pathname.endsWith('/captures')) return undefined;

    return new Promise((_resolve, reject) => {
      init?.signal?.addEventListener(
        'abort',
        () => {
          aborted = true;
          reject(new Error('aborted'));
        },
        { once: true },
      );
      reached();
    });
  };

  const capturing = f.worker.handle({ action: 'capture', tabId: 1 }, f.popup);

  await paused;
  expect((await f.worker.handle({ action: 'disconnect', tabId: 1 }, f.popup)).ok).toBe(true);
  expect(aborted).toBe(true);
  expect((await capturing).ok).toBe(false);
  expect(f.requests).toHaveLength(0);
});

test('an explicitly selected receiver works with multiple desktop windows', async () => {
  const f = chromeFixture();
  const worker = createWorker(f.api, f.fetcher);
  const receiver = { id: crypto.randomUUID(), name: 'Other desktop' };

  f.state.receivers.push(receiver);
  expect(
    await worker.handle({ action: 'discover', origin: connect(f.receiverId).origin }, f.popup),
  ).toMatchObject({ ok: true, receivers: f.state.receivers });
  expect((await worker.handle(connect(receiver.id), f.popup)).ok).toBe(true);
  expect((await worker.handle({ action: 'capture', tabId: 1 }, f.popup)).ok).toBe(true);
  expect(f.requests[0]).toMatchObject({ receiverId: receiver.id });
});

test('a redeemed pairing is revoked even if failed storage cannot be cleared', async () => {
  const f = chromeFixture();
  const backend = createBackend(f.api, createAuthority(), f.fetcher);

  f.api.storage.local.set = async () => {
    throw new Error('Storage failed');
  };
  f.state.onFetch = async (url) => {
    if (url.pathname.endsWith('/redeem')) {
      f.api.storage.local.remove = async () => {
        throw new Error('Storage cleanup failed');
      };
    }

    return undefined;
  };
  await expect(backend.pair(f.code)).rejects.toThrow('Pairing could not finish');
  expect(f.fetches.filter(({ url }) => url.pathname.endsWith('/disconnect'))).toHaveLength(1);
  expect(await backend.current()).toBeNull();
});
