import { afterAll, beforeEach, expect, test } from 'bun:test';

import { eventually } from '@visor/testing/eventually.fixture';

import { mockCropGraphics, screenshotFixture } from './capture/crop.fixture';
import { chromeFixture } from './testing/chrome.fixture';
import { createWorker } from './worker';

const connect = (receiverId: string) => ({
  action: 'connect',
  tabId: 1,
  origin: 'http://localhost:3141',
  key: 'chat:1',
  receiverId,
});

const disconnected = {
  ok: true,
  state: {
    binding: null,
    picking: false,
    error: null,
    control: { enabled: false, status: 'off', error: null },
  },
} as const;

const graphics = mockCropGraphics();

afterAll(graphics.restore);
beforeEach(() => {
  graphics.state.onDecode = async () => {};
  graphics.state.onEncode = async () => {};
  graphics.state.onBuffer = async () => {};
});

const connected = async () => {
  const fixture = chromeFixture();

  fixture.state.screenshotImage = screenshotFixture();

  const worker = createWorker(fixture.api, fixture.fetcher);

  worker.register();
  expect((await worker.handle(connect(fixture.receiverId), fixture.popup)).ok).toBe(true);

  return { ...fixture, worker };
};

const selection = {
  viewport: { width: 800, height: 600, scrollX: 0, scrollY: 0 },
  box: { x: 0, y: 0, width: 10, height: 10 },
  element: { selector: 'div', html: '<div>Hi</div>', text: 'Hi', styles: {} },
};

test('only the exact extension popup can issue commands', async () => {
  const f = chromeFixture();
  const worker = createWorker(f.api, f.fetcher);

  for (const sender of [
    f.picker,
    {},
    { ...f.popup, id: 'foreign' },
    { ...f.popup, url: `${f.popup.url}?fake` },
    { ...f.popup, tab: f.tabs.get(1) },
  ]) {
    expect(
      (await worker.handle({ action: 'discover', origin: 'http://localhost:3141' }, sender)).ok,
    ).toBe(false);
  }

  expect(f.fetches).toHaveLength(0);
  expect(
    await worker.handle({ action: 'discover', origin: 'http://localhost:3141' }, f.popup),
  ).toEqual({
    ok: true,
    conversations: [{ origin: 'http://localhost:3141', key: 'chat:1', title: 'Conversation' }],
    receivers: f.state.receivers,
  });
  f.state.granted = false;
  expect(
    (await worker.handle({ action: 'discover', origin: 'http://localhost:3141' }, f.popup)).ok,
  ).toBe(false);
});

test('discovery proxies the chosen instance through the exact paired backend origin', async () => {
  const f = chromeFixture();
  const worker = createWorker(f.api, f.fetcher);

  expect(
    (await worker.handle({ action: 'discover', origin: 'http://localhost:9999' }, f.popup)).ok,
  ).toBe(true);
  expect(f.fetches).toHaveLength(1);
  expect(f.fetches[0]?.url.origin).toBe('http://localhost:3141');

  const body = f.fetches[0]?.init?.body;

  expect(JSON.parse(typeof body === 'string' ? body : '')).toEqual({
    origin: 'http://localhost:9999',
  });
});

test('bindings are per source tab, survive restart, and captures import only a sanitized URL', async () => {
  const f = await connected();

  expect(f.badges.get(1)).toBe('Visor');
  expect(await f.worker.handle({ action: 'status', tabId: 3 }, f.popup)).toEqual(disconnected);

  const restarted = createWorker(f.api, f.fetcher);

  expect((await restarted.handle({ action: 'capture', tabId: 1 }, f.popup)).ok).toBe(true);
  expect(f.state.screenshotCount).toBe(1);
  expect(f.requests).toMatchObject([
    {
      key: 'chat:1',
      receiverId: f.receiverId,
      pick: {
        kind: 'view',
        url: 'https://source.test/page',
        image: f.state.screenshotImage,
        size: { width: 800, height: 600 },
      },
    },
  ]);
  expect((await f.worker.handle({ action: 'disconnect', tabId: 1 }, f.popup)).ok).toBe(true);
  expect([f.badges.get(1), f.titles.get(1)]).toEqual(['', 'Visor']);
  expect(f.stored).toEqual({});
});

test('an inactive source never reaches the screenshot API', async () => {
  const f = await connected();
  const source = f.tabs.get(1);
  const other = f.tabs.get(3);

  if (!source || !other) throw new Error('Fixture missing');

  source.active = false;
  other.active = true;
  expect((await f.worker.handle({ action: 'capture', tabId: 1 }, f.popup)).ok).toBe(false);
  expect(f.state.screenshotCount).toBe(0);
});

test.each([
  'activation ABA',
  'navigation ABA',
  'tab closed',
  'document',
  'conversation closed',
  'backend revoked',
  'pairing generation',
] as const)('rejects %s during capture', async (change) => {
  const f = await connected();

  f.state.onScreenshot = () => {
    if (change === 'activation ABA') {
      f.activated.emit({ tabId: 3, windowId: 10 });
      f.activated.emit({ tabId: 1, windowId: 10 });
    } else if (change === 'navigation ABA') {
      f.updated.emit(1, { status: 'loading' });
      f.updated.emit(1, { status: 'complete' });
    } else if (change === 'tab closed') {
      f.removed.emit(1);
    } else if (change === 'document') {
      f.documents.set(1, 'new-document');
    } else if (change === 'conversation closed') {
      f.state.conversation = { key: 'chat:2', title: 'Other' };
    } else if (change === 'backend revoked') {
      f.state.auth = false;
    } else {
      void f.worker.handle({ action: 'pair', code: f.code }, f.popup);
    }
  };
  expect((await f.worker.handle({ action: 'capture', tabId: 1 }, f.popup)).ok).toBe(false);
  expect(f.requests).toHaveLength(0);
});

test.each(['width', 'height', 'scrollX', 'scrollY'] as const)(
  'rejects a viewport %s change during capture',
  async (dimension) => {
    const f = await connected();

    f.state.onScreenshot = () => {
      f.state.viewport[dimension] += 1;
    };
    expect((await f.worker.handle({ action: 'capture', tabId: 1 }, f.popup)).ok).toBe(false);
    expect(f.requests).toHaveLength(0);
  },
);

test('viewport movement during destination validation rejects before the screenshot', async () => {
  const f = await connected();

  f.state.onContext = () => {
    f.state.viewport.scrollY += 100;
  };
  expect((await f.worker.handle({ action: 'capture', tabId: 1 }, f.popup)).ok).toBe(false);
  expect(f.state.screenshotCount).toBe(0);
  expect(f.requests).toHaveLength(0);
});

test('rejects a picker result from the old viewport before taking a screenshot', async () => {
  const f = await connected();

  await f.worker.handle({ action: 'pick', tabId: 1 }, f.popup);
  f.state.viewport.scrollY = 100;
  expect(
    (
      await f.worker.handle(
        { action: 'pick-result', nonce: f.pickers[0], result: selection },
        f.picker,
      )
    ).ok,
  ).toBe(false);
  expect(f.state.screenshotCount).toBe(0);
});

test('an unavailable conversation rejects before taking a screenshot', async () => {
  const f = await connected();

  f.state.conversation = { key: 'chat:2', title: 'Other' };
  expect((await f.worker.handle({ action: 'capture', tabId: 1 }, f.popup)).ok).toBe(false);
  expect(f.state.screenshotCount).toBe(0);
});

const cleared = (f: Awaited<ReturnType<typeof connected>>) =>
  eventually(
    async () =>
      Bun.deepEquals(
        await f.worker.handle({ action: 'status', tabId: 1 }, f.popup),
        disconnected,
      ) && Object.keys(f.stored).length === 0,
    { message: 'The binding was never cleared.' },
  );

test.each(['revoked', 'source closed', 'forget', 'cross origin'] as const)(
  '%s clears the binding and picker',
  async (change) => {
    const f = await connected();

    expect((await f.worker.handle({ action: 'pick', tabId: 1 }, f.popup)).ok).toBe(true);

    if (change === 'revoked') {
      f.state.granted = false;
      f.revoked.emit();
    } else if (change === 'cross origin') {
      const source = f.tabs.get(1);

      if (!source) throw new Error('Fixture missing');

      source.url = 'https://other.test/';
      f.updated.emit(1, { url: source.url });
    } else if (change === 'forget') {
      await f.worker.handle({ action: 'forget' }, f.popup);
    } else {
      f.tabs.delete(1);
      f.removed.emit(1);
    }

    await cleared(f);
    expect(await f.worker.handle({ action: 'status', tabId: 1 }, f.popup)).toEqual(disconnected);
    expect(f.badges.get(1)).toBe('');
    expect(f.stored).toEqual({});
  },
);

test.each(['https://elsewhere.test/', 'https://source.test:9443/'])(
  'observed cross-origin or port navigation clears a binding even after returning: %s',
  async (url) => {
    const f = await connected();

    f.updated.emit(1, { url });
    f.updated.emit(1, { url: f.tabs.get(1)?.url });
    await cleared(f);
    expect(await f.worker.handle({ action: 'status', tabId: 1 }, f.popup)).toEqual(disconnected);
    expect(f.stored).toEqual({});
  },
);

test('same-origin navigation keeps the binding but cancels selection', async () => {
  const f = await connected();

  await f.worker.handle({ action: 'pick', tabId: 1 }, f.popup);
  f.updated.emit(1, { status: 'loading' });
  await eventually(() => f.state.cancelCount > 0, { message: 'The picker was never cancelled.' });
  expect(await f.worker.handle({ action: 'status', tabId: 1 }, f.popup)).toMatchObject({
    ok: true,
    state: { binding: { tabId: 1 }, picking: false },
  });
  expect(f.state.cancelCount).toBe(1);
  expect(f.state.screenshotCount).toBe(0);
});

test('picker results require the issued nonce and exact top-frame document, and cannot replay', async () => {
  const f = await connected();

  await f.worker.handle({ action: 'pick', tabId: 1 }, f.popup);

  const message = { action: 'pick-result', nonce: f.pickers[0], result: selection };

  for (const sender of [
    { ...f.picker, frameId: 1 },
    { ...f.picker, documentId: 'old' },
    { ...f.picker, documentLifecycle: 'prerender' as const },
    { ...f.picker, url: 'https://other.test/' },
  ]) {
    expect((await f.worker.handle(message, sender)).ok).toBe(false);
  }

  expect((await f.worker.handle({ ...message, nonce: crypto.randomUUID() }, f.picker)).ok).toBe(
    false,
  );
  expect(f.state.screenshotCount).toBe(0);

  const restarted = createWorker(f.api, f.fetcher);

  expect((await restarted.handle(message, f.picker)).ok).toBe(true);
  expect((await restarted.handle(message, f.picker)).ok).toBe(false);
  expect(f.requests).toMatchObject([{ pick: { kind: 'element', element: { text: 'Hi' } } }]);
});

test('expired persisted picker requests are cancelled after restart', async () => {
  const f = await connected();

  await f.worker.handle({ action: 'pick', tabId: 1 }, f.popup);

  const stored = f.stored['visor-connection:1'];

  if (
    typeof stored !== 'object' ||
    !stored ||
    !('pending' in stored) ||
    typeof stored.pending !== 'object' ||
    !stored.pending
  ) {
    throw new Error('Fixture missing pending picker');
  }

  Object.assign(stored.pending, { expires: 0 });

  const restarted = createWorker(f.api, f.fetcher);

  expect(
    (await restarted.handle({ action: 'pick-result', nonce: f.pickers[0], result: null }, f.picker))
      .ok,
  ).toBe(false);
  expect(await restarted.handle({ action: 'status', tabId: 1 }, f.popup)).toMatchObject({
    ok: true,
    state: { picking: false, error: 'Element selection timed out. Try again.' },
  });
  expect(f.state.cancelCount).toBe(1);
  expect(f.state.screenshotCount).toBe(0);
});

test.each(['disconnect', 'revoke'])('%s during a capture prevents import', async (action) => {
  const f = await connected();

  f.state.onScreenshot = () => {
    if (action === 'disconnect') void f.worker.handle({ action: 'disconnect', tabId: 1 }, f.popup);
    else {
      f.state.granted = false;
      f.revoked.emit();
    }
  };
  expect((await f.worker.handle({ action: 'capture', tabId: 1 }, f.popup)).ok).toBe(false);
  expect(f.requests).toHaveLength(0);
});

test.each([
  ['snapshot', 'disconnect'],
  ['permission', 'disconnect'],
  ['tab lookup', 'disconnect'],
  ['snapshot', 'reconnect'],
  ['permission', 'reconnect'],
  ['tab lookup', 'reconnect'],
  ['permission', 'forget'],
  ['permission', 'pair'],
] as const)('cancels capture when %s pauses before a late %s', async (boundary, action) => {
  const f = await connected();
  let release = () => {};
  let reached = () => {};

  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });

  const paused = new Promise<void>((resolve) => {
    reached = resolve;
  });

  let finalImport = false;

  const pause = async () => {
    finalImport = false;
    reached();
    await pending;
  };

  f.state.onSnapshot = async (count) => {
    if (count !== 4) return;

    finalImport = true;

    if (boundary === 'snapshot') await pause();
  };
  f.state.onPermission = async () => {
    if (finalImport && boundary === 'permission') await pause();
  };
  f.state.onTab = async (tabId) => {
    if (finalImport && boundary === 'tab lookup' && tabId === 1) await pause();
  };

  const capture = f.worker.handle({ action: 'capture', tabId: 1 }, f.popup);

  try {
    await paused;

    const command =
      action === 'disconnect'
        ? { action, tabId: 1 }
        : action === 'reconnect'
          ? connect(f.receiverId)
          : action === 'pair'
            ? { action, code: f.code }
            : { action };

    expect((await f.worker.handle(command, f.popup)).ok).toBe(true);
  } finally {
    release();
  }

  expect((await capture).ok).toBe(false);
  expect(f.requests).toHaveLength(0);
});

test.each(
  (['decode', 'encode', 'buffer'] as const).flatMap((boundary) =>
    (
      [
        'disconnect',
        'reconnect',
        'forget',
        'pair',
        'revoke',
        'document',
        'viewport',
        'activation ABA',
        'navigation ABA',
      ] as const
    ).map((change) => [boundary, change] as const),
  ),
)('element crop paused at %s rejects a late %s', async (boundary, change) => {
  const f = await connected();

  await f.worker.handle({ action: 'pick', tabId: 1 }, f.popup);
  let release = () => {};
  let reached = () => {};

  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });

  const paused = new Promise<void>((resolve) => {
    reached = resolve;
  });

  const pause = async () => {
    reached();
    await pending;
  };

  if (boundary === 'decode') graphics.state.onDecode = pause;
  else if (boundary === 'encode') graphics.state.onEncode = pause;
  else graphics.state.onBuffer = pause;

  const capture = f.worker.handle(
    { action: 'pick-result', nonce: f.pickers[0], result: selection },
    f.picker,
  );

  try {
    await paused;

    if (change === 'disconnect') await f.worker.handle({ action: 'disconnect', tabId: 1 }, f.popup);
    else if (change === 'reconnect') await f.worker.handle(connect(f.receiverId), f.popup);
    else if (change === 'forget') await f.worker.handle({ action: 'forget' }, f.popup);
    else if (change === 'pair') await f.worker.handle({ action: 'pair', code: f.code }, f.popup);
    else if (change === 'revoke') {
      f.state.granted = false;
      f.revoked.emit();
    } else if (change === 'document') f.documents.set(1, 'replacement-document');
    else if (change === 'viewport') f.state.viewport.scrollX += 1;
    else if (change === 'activation ABA') {
      f.activated.emit({ tabId: 3, windowId: 10 });
      f.activated.emit({ tabId: 1, windowId: 10 });
    } else {
      f.updated.emit(1, { status: 'loading' });
      f.updated.emit(1, { status: 'complete' });
    }
  } finally {
    release();
  }

  expect((await capture).ok).toBe(false);
  expect(f.requests).toHaveLength(0);
});

test('disconnect during connection discovery cannot recreate the binding', async () => {
  const f = chromeFixture();
  const worker = createWorker(f.api, f.fetcher);

  f.state.onContext = () => {
    void worker.handle({ action: 'disconnect', tabId: 1 }, f.popup);
  };
  expect((await worker.handle(connect(f.receiverId), f.popup)).ok).toBe(false);
  expect(await worker.handle({ action: 'status', tabId: 1 }, f.popup)).toEqual(disconnected);
});

test('source URLs with credentials or unsupported schemes cannot connect', async () => {
  for (const url of [
    'https://user:secret@source.test/',
    'file:///private/page',
    'chrome://settings/',
  ]) {
    const f = chromeFixture();
    const source = f.tabs.get(1);

    if (!source) throw new Error('Fixture missing');

    source.url = url;

    const worker = createWorker(f.api, f.fetcher);

    expect((await worker.handle(connect(f.receiverId), f.popup)).ok).toBe(false);
    expect(f.fetches).toHaveLength(0);
  }
});

test('Escape cancellation does not capture or import', async () => {
  const f = await connected();

  await f.worker.handle({ action: 'pick', tabId: 1 }, f.popup);
  expect(
    (await f.worker.handle({ action: 'pick-result', nonce: f.pickers[0], result: null }, f.picker))
      .ok,
  ).toBe(true);
  expect(f.state.screenshotCount).toBe(0);
});

test.each(['missing', 'different', 'legacy'] as const)(
  'restart discards %s pairing generation on a session binding',
  async (change) => {
    const f = await connected();
    const stored = f.stored['visor-connection:1'];

    if (
      typeof stored !== 'object' ||
      !stored ||
      !('binding' in stored) ||
      typeof stored.binding !== 'object' ||
      !stored.binding
    ) {
      throw new Error('Fixture missing');
    }

    if (change === 'missing') delete f.local['visor-backend-pairing'];
    else if (change === 'different') {
      Object.assign(stored.binding, { pairingId: crypto.randomUUID() });
    } else Reflect.deleteProperty(stored.binding, 'pairingId');

    const restarted = createWorker(f.api, f.fetcher);

    expect(await restarted.handle({ action: 'status', tabId: 1 }, f.popup)).toEqual(disconnected);
    expect(f.stored).toEqual({});
  },
);
