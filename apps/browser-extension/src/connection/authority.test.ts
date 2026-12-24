import { afterEach, describe, expect, test, vi } from 'bun:test';

import { CONTROL_POLL_MS } from '@visor/shared/browser/browser-extension-control';

import { nextTurn } from '../control/broker.fixture';
import { advance, controlFixture } from '../control/worker.fixture';

type Fixture = ReturnType<typeof controlFixture>;

const fixtures: Fixture[] = [];
const off = { enabled: false, status: 'off', error: null };

const fixture = () => {
  const f = controlFixture();

  fixtures.push(f);

  return f;
};

afterEach(async () => {
  for (const f of fixtures.splice(0)) {
    for (const tabId of [1, 3]) await control(f, tabId, false);

    f.close();
  }
});

const handle = (f: Fixture, request: Record<string, unknown>) => f.worker.handle(request, f.popup);

const connect = (f: Fixture, tabId: number) =>
  handle(f, {
    action: 'connect',
    tabId,
    origin: 'http://localhost:3141',
    key: 'chat:1',
  });

const control = (f: Fixture, tabId: number, enabled: boolean) =>
  handle(f, { action: 'set-control', tabId, enabled });

const status = (f: Fixture, tabId: number) => handle(f, { action: 'status', tabId });

const calls = (f: Fixture, path: string) =>
  f.fetches.filter(({ url }) => url.pathname.endsWith(path));

const controlled = async (f: Fixture, tabId: number) => {
  expect((await connect(f, tabId)).ok).toBe(true);
  expect(await control(f, tabId, true)).toMatchObject({
    ok: true,
    state: { control: { enabled: true, status: 'ready' } },
  });
};

describe('grant', () => {
  test('only a connected tab may act, and only for itself', async () => {
    const f = fixture();

    expect(await handle(f, { action: 'capture', tabId: 1 })).toEqual({
      ok: false,
      error: 'Connect this source tab to a Visor conversation first.',
    });
    expect(await control(f, 1, true)).toEqual({
      ok: false,
      error: 'Connect this tab again before enabling control.',
    });
    expect((await connect(f, 1)).ok).toBe(true);

    for (const action of ['capture', 'pick']) {
      expect((await handle(f, { action, tabId: 3 })).ok).toBe(false);
    }

    expect((await control(f, 3, true)).ok).toBe(false);
    expect(calls(f, '/control-grant')).toHaveLength(0);
    expect(f.state.screenshotCount).toBe(0);
    expect(f.pickers).toHaveLength(0);
    expect(await control(f, 1, true)).toMatchObject({
      ok: true,
      state: { control: { enabled: true } },
    });
    expect(await status(f, 3)).toMatchObject({ state: { binding: null, control: off } });
    expect([f.badges.get(1), f.badges.get(3)]).toEqual(['Ctrl', undefined]);
  });
});

describe('revoke', () => {
  test('turning control off revokes the grant on the server and keeps the binding', async () => {
    const f = fixture();

    await controlled(f, 1);
    expect(await control(f, 1, false)).toMatchObject({
      ok: true,
      state: { binding: { tabId: 1 }, control: off },
    });
    await f.arrived('control-revoke');

    const body = calls(f, '/control-revoke')[0]?.init?.body;

    expect(JSON.parse(typeof body === 'string' ? body : '')).toEqual({
      grantId: f.grantId,
    });
    expect(f.badges.get(1)).toBe('Visor');
  });

  test('disconnect revokes control and the binding together', async () => {
    const f = fixture();

    await controlled(f, 1);
    expect(await handle(f, { action: 'disconnect', tabId: 1 })).toMatchObject({
      ok: true,
      state: { binding: null, control: off },
    });
    await f.arrived('control-revoke');
    expect(f.badges.get(1)).toBe('');
    expect(f.stored).toEqual({});
  });

  test('forget revokes every tab and the server pairing', async () => {
    const f = fixture();

    await controlled(f, 1);
    await controlled(f, 3);
    expect(await handle(f, { action: 'forget' })).toEqual({ ok: true, pairing: null });

    for (const tabId of [1, 3]) {
      expect(await status(f, tabId)).toMatchObject({ state: { binding: null, control: off } });
    }

    expect(calls(f, '/disconnect')).toHaveLength(1);
    expect(calls(f, '/control-revoke')).toHaveLength(2);
    expect([f.badges.get(1), f.badges.get(3)]).toEqual(['', '']);
    expect(f.stored).toEqual({});
  });

  test('losing host access revokes every tab and the pairing', async () => {
    const f = fixture();

    await controlled(f, 1);
    await controlled(f, 3);
    f.state.granted = false;
    f.revoked.emit();
    await nextTurn();
    expect([f.badges.get(1), f.badges.get(3)]).toEqual(['', '']);
    expect(await handle(f, { action: 'pair-status' })).toEqual({ ok: true, pairing: null });

    for (const tabId of [1, 3]) {
      expect(await status(f, tabId)).toMatchObject({ state: { binding: null, control: off } });
    }

    expect(f.local).toEqual({});
    await f.arrived('control-revoke', 2);
    expect(calls(f, '/control-revoke').every(({ init }) => !init?.signal?.aborted)).toBe(true);
  });

  test('any permission removal drops every binding and control but keeps an allowed pairing', async () => {
    const f = fixture();

    await controlled(f, 1);
    f.revoked.emit();
    await f.arrived('control-revoke');
    expect(await status(f, 1)).toMatchObject({ state: { binding: null, control: off } });
    expect(await handle(f, { action: 'pair-status' })).toMatchObject({
      ok: true,
      pairing: { id: f.pairingId },
    });
    expect((await connect(f, 1)).ok).toBe(true);
  });

  test('a backend 401 during a control poll revokes control and the pairing', async () => {
    const f = fixture();
    const respond = f.state.onFetch;
    const unauthorized = Promise.withResolvers<void>();

    f.state.onFetch = async (url, init) => {
      if (!url.pathname.endsWith('/control-poll')) return respond(url, init);

      unauthorized.resolve();

      return new Response(null, { status: 401 });
    };
    await controlled(f, 1);
    await unauthorized.promise;
    await nextTurn();
    expect(f.local['visor-backend-pairing']).toBeUndefined();
    expect(await status(f, 1)).toMatchObject({ state: { binding: null, control: off } });
  });
});

describe('stale tab', () => {
  test('closing a tab revokes its control and binding', async () => {
    const f = fixture();

    await controlled(f, 1);
    f.tabs.delete(1);
    f.removed.emit(1);
    await f.arrived('control-revoke');
    expect(await status(f, 1)).toMatchObject({ state: { binding: null, control: off } });
    expect(f.stored).toEqual({});
  });

  test('an update without a readable URL revokes control but keeps a still-valid binding', async () => {
    const f = fixture();

    await controlled(f, 1);
    f.updated.emit(1, { status: 'loading' }, { id: 1 } as chrome.tabs.Tab);
    expect(await status(f, 1)).toMatchObject({ state: { binding: { tabId: 1 }, control: off } });
    await f.arrived('control-revoke');
  });

  test('any tab update while a grant registers rejects and revokes the late grant', async () => {
    const f = fixture();
    const entered = Promise.withResolvers<void>();
    const pending = Promise.withResolvers<void>();

    expect((await connect(f, 1)).ok).toBe(true);
    f.control.beforeGrant = async () => {
      entered.resolve();
      await pending.promise;
    };

    const enabling = control(f, 1, true);

    await entered.promise;
    f.updated.emit(1, { title: 'Renamed' }, f.tabs.get(1));
    pending.resolve();
    expect((await enabling).ok).toBe(false);
    expect(await status(f, 1)).toMatchObject({ state: { binding: { tabId: 1 }, control: off } });
    await f.arrived('control-revoke');

    const body = calls(f, '/control-revoke')[0]?.init?.body;

    expect(JSON.parse(typeof body === 'string' ? body : '')).toEqual({
      grantId: f.grantId,
    });
  });

  test('a tab update as a poll starts keeps control and polls again', async () => {
    const f = fixture();
    const polled = Promise.withResolvers<void>();
    const first = Promise.withResolvers<void>();
    const entered = Promise.withResolvers<void>();
    const pending = Promise.withResolvers<void>();
    let polls = 0;
    let reads = 0;

    // Hold the first poll, so the next tab read after it is the second poll checking its connection.
    f.control.beforePoll = async () => {
      if (polls++) return;

      polled.resolve();
      await first.promise;
    };
    await controlled(f, 1);
    await polled.promise;

    try {
      vi.useFakeTimers();
      f.state.onTab = async () => {
        if (reads++) return;

        entered.resolve();
        await pending.promise;
      };
      first.resolve();
      await advance(CONTROL_POLL_MS);
      await f.arrived('control-poll');
      await advance(0);
      await entered.promise;
      await f.queue({ type: 'snapshot' });
      f.updated.emit(1, { title: 'Renamed' }, f.tabs.get(1));
      pending.resolve();
      await advance(1000);
      await f.arrived('control-result');
    } finally {
      vi.useRealTimers();
    }

    expect(calls(f, '/control-revoke')).toHaveLength(0);
    expect(await status(f, 1)).toMatchObject({
      state: { binding: { tabId: 1 }, control: { enabled: true, error: null } },
    });
  });

  test('a tab update while a poll is in flight leaves its command to run', async () => {
    const f = fixture();
    const entered = Promise.withResolvers<void>();
    const pending = Promise.withResolvers<void>();

    f.control.beforePoll = async () => {
      entered.resolve();
      await pending.promise;
    };
    await f.queue({ type: 'snapshot' });
    await controlled(f, 1);
    await entered.promise;
    f.updated.emit(1, { title: 'Renamed' }, f.tabs.get(1));
    pending.resolve();
    await f.arrived('control-result');
    expect(f.results[0]?.output).toMatchObject({ type: 'text' });
    expect(f.injections).toHaveLength(1);
    expect(calls(f, '/control-revoke')).toHaveLength(0);
    expect(await status(f, 1)).toMatchObject({
      state: { binding: { tabId: 1 }, control: { enabled: true, error: null } },
    });
  });

  test('a command that finds the page still loading runs once it has', async () => {
    const f = fixture();
    const loading = Promise.withResolvers<void>();
    const tab = f.tabs.get(1);

    if (!tab) throw new Error('Missing fixture tab');

    f.control.afterPoll = async () => {
      f.control.afterPoll = async () => {};
      tab.pendingUrl = 'https://source.test/next';
      setTimeout(() => {
        delete tab.pendingUrl;
        loading.resolve();
      }, 50);
    };
    await f.queue({ type: 'snapshot' });
    await controlled(f, 1);
    await loading.promise;
    await f.arrived('control-result');
    expect(f.results[0]?.output).toMatchObject({ type: 'text' });
    expect(f.injections).toHaveLength(1);
  });
});

describe('reconnect', () => {
  test('reconnecting a controlled tab revokes control and starts a fresh binding', async () => {
    const f = fixture();

    await controlled(f, 1);
    expect(await connect(f, 1)).toMatchObject({
      ok: true,
      state: { binding: { tabId: 1 }, control: off },
    });
    await f.arrived('control-revoke');
    expect(f.badges.get(1)).toBe('Visor');
  });

  test('re-pairing drops every binding, and connecting again needs the new pairing', async () => {
    const f = fixture();

    expect((await connect(f, 1)).ok).toBe(true);
    expect((await connect(f, 3)).ok).toBe(true);
    expect((await handle(f, { action: 'pair', code: f.code })).ok).toBe(true);

    for (const tabId of [1, 3]) {
      expect(await status(f, tabId)).toMatchObject({ state: { binding: null } });
    }

    expect(await handle(f, { action: 'forget' })).toEqual({ ok: true, pairing: null });
    expect(await connect(f, 1)).toEqual({
      ok: false,
      error: 'Connect the extension to Visor first.',
    });
  });
});

describe('second tab', () => {
  test('control and bindings are independent per tab', async () => {
    const f = fixture();

    await controlled(f, 1);
    await controlled(f, 3);
    expect([f.badges.get(1), f.badges.get(3)]).toEqual(['Ctrl', 'Ctrl']);
    expect(await control(f, 3, false)).toMatchObject({ state: { control: off } });
    expect(await status(f, 1)).toMatchObject({ state: { control: { status: 'ready' } } });
    expect(await control(f, 3, true)).toMatchObject({ state: { control: { status: 'ready' } } });
    expect((await handle(f, { action: 'disconnect', tabId: 3 })).ok).toBe(true);
    expect(await status(f, 1)).toMatchObject({
      state: { binding: { tabId: 1 }, control: { status: 'ready' } },
    });
    f.tabs.delete(3);
    f.removed.emit(3);
    f.updated.emit(3, { url: 'https://elsewhere.test/' });
    expect(await status(f, 1)).toMatchObject({
      state: { binding: { tabId: 1 }, control: { status: 'ready' } },
    });
    expect([f.badges.get(1), f.badges.get(3)]).toEqual(['Ctrl', '']);
  });

  test('a second tab cannot answer a picker issued to the first', async () => {
    const f = fixture();

    expect((await connect(f, 1)).ok).toBe(true);
    expect((await connect(f, 3)).ok).toBe(true);
    expect((await handle(f, { action: 'pick', tabId: 1 })).ok).toBe(true);
    expect(
      (
        await f.worker.handle(
          { action: 'pick-result', nonce: f.pickers[0], result: null },
          {
            ...f.picker,
            tab: f.tabs.get(3),
            documentId: 'other-document',
            url: 'https://other.test/',
          },
        )
      ).ok,
    ).toBe(false);
    expect(await status(f, 1)).toMatchObject({ state: { picking: true } });
  });
});

test('host permission teardown leaves slow server revocations alive', async () => {
  const f = fixture();
  const pending = Promise.withResolvers<void>();

  await controlled(f, 1);

  const respond = f.state.onFetch;

  f.state.onFetch = async (url, init) => {
    if (url.pathname.endsWith('/control-revoke')) await pending.promise;

    return respond(url, init);
  };

  try {
    f.state.granted = false;
    f.revoked.emit();
    await nextTurn();
    expect(f.local).toEqual({});
    expect(calls(f, '/control-revoke')).toHaveLength(1);
    expect(calls(f, '/control-revoke')[0]?.init?.signal?.aborted).toBe(false);
    expect(f.injections).toHaveLength(0);
  } finally {
    pending.resolve();
  }
});
