import { afterEach, expect, jest, setSystemTime, test } from 'bun:test';

import { CONTROL_COMMAND_MS, CONTROL_POLL_MS } from '@visor/shared/browser-extension-control';

import { screenshotFixture } from '../capture/crop.fixture';
import { createWorker } from '../worker';
import { nextTurn } from './broker.fixture';
import { advance, controlFixture, gate, until } from './worker.fixture';

const fixtures: ReturnType<typeof controlFixture>[] = [];

const fixture = async () => {
  const f = controlFixture();

  fixtures.push(f);
  expect((await f.connect()).ok).toBe(true);

  return f;
};

afterEach(async () => {
  jest.useRealTimers();
  setSystemTime();

  for (const f of fixtures.splice(0)) {
    await f.request(false);
    f.close();
  }
});

const off = { enabled: false, status: 'off', error: null };

test('control defaults off and cannot be enabled by a page message', async () => {
  const f = await fixture();

  await f.queue({ type: 'snapshot' });
  expect(await f.status()).toMatchObject({ state: { control: off } });
  expect(
    (await f.worker.handle({ action: 'set-control', tabId: 1, enabled: true }, f.picker)).ok,
  ).toBe(false);
  expect(f.fetches.some(({ url }) => url.pathname.includes('/control-'))).toBe(false);
  expect(f.injections).toHaveLength(0);
});

test('explicit control is scoped to the binding and never persisted or restored', async () => {
  const f = await fixture();

  expect(await f.request(true)).toMatchObject({
    ok: true,
    state: { control: { enabled: true, status: 'ready' } },
  });
  expect(JSON.stringify(f.stored)).not.toContain(f.grantId);

  const grant = f.fetches.find(({ url }) => url.pathname.endsWith('/control-grant'));

  expect(JSON.parse(String(grant?.init?.body))).toEqual({
    origin: 'http://localhost:3141',
    key: 'chat:1',
    approve: true,
    page: { sourceOrigin: 'https://source.test', title: '' },
  });
  expect(grant?.init).toMatchObject({
    method: 'POST',
    credentials: 'omit',
    redirect: 'error',
    cache: 'no-store',
  });

  expect([f.badges.get(1), f.titles.get(1)]).toEqual([
    'Ctrl',
    'Visor: agent control is on for Conversation',
  ]);

  const restarted = createWorker(f.api, f.fetcher);

  expect(await restarted.handle({ action: 'status', tabId: 1 }, f.popup)).toMatchObject({
    state: { control: off },
  });
  expect([f.badges.get(1), f.titles.get(1)]).toEqual(['Visor', 'Visor: connected to Conversation']);
  expect(await f.worker.handle({ action: 'status', tabId: 3 }, f.popup)).toMatchObject({
    state: { control: off },
  });
  await f.connect();
  expect(await f.status()).toMatchObject({ state: { control: off } });
});

test.each(['off', 'disconnect', 'forget', 'permission', 'reconnect'] as const)(
  '%s during grant registration invalidates immediately and rejects a late success',
  async (action) => {
    const f = await fixture();
    const entered = gate();
    const pending = gate();

    f.control.beforeGrant = async () => {
      entered.release();
      await pending.promise;
    };

    const enabling = f.request(true);

    await entered.promise;

    if (action === 'off') await f.request(false);
    else if (action === 'disconnect')
      await f.worker.handle({ action: 'disconnect', tabId: 1 }, f.popup);
    else if (action === 'forget') await f.worker.handle({ action: 'forget' }, f.popup);
    else if (action === 'reconnect') await f.connect();
    else {
      f.state.granted = false;
      f.revoked.emit();
      await until(() => f.local['visor-backend-pairing'] === undefined);
    }

    pending.release();
    expect((await enabling).ok).toBe(false);
    expect(await f.status()).toMatchObject({ state: { control: off } });
    expect(f.injections).toHaveLength(0);

    const registration = f.fetches.find(({ url }) => url.pathname.endsWith('/control-grant'));

    expect(registration?.init?.signal?.aborted).toBe(false);
    await f.arrived('control-revoke');

    const revocations = f.fetches.filter(({ url }) => url.pathname.endsWith('/control-revoke'));

    expect(revocations).toHaveLength(1);
    expect(JSON.parse(String(revocations[0]?.init?.body))).toEqual({ grantId: f.grantId });
    expect(new Headers(revocations[0]?.init?.headers).get('Authorization')).toBe(
      `Bearer ${f.token}`,
    );
    expect(
      f.fetches.filter(({ url }) => /\/control-(poll|result)$/.test(url.pathname)),
    ).toHaveLength(0);
  },
);

test('off wins while enable is still reading the connection', async () => {
  const f = await fixture();
  const entered = gate();
  const pending = gate();

  f.state.onTab = async () => {
    entered.release();
    await pending.promise;
  };

  const enabling = f.request(true);

  await entered.promise;
  f.state.onTab = async () => {};
  await f.request(false);
  pending.release();
  expect((await enabling).ok).toBe(false);
  expect(await f.status()).toMatchObject({ state: { control: off } });
  expect(f.fetches.some(({ url }) => url.pathname.endsWith('/control-grant'))).toBe(false);
});

test('a pending cross-origin navigation cannot regain control by returning before lookup resolves', async () => {
  const f = await fixture();

  await f.request(true);
  f.updated.emit(1, { status: 'loading' }, {
    ...f.tabs.get(1),
    pendingUrl: 'https://other.test/',
  } as chrome.tabs.Tab);
  f.updated.emit(1, { status: 'complete' }, f.tabs.get(1));
  expect(await f.status()).toMatchObject({ state: { control: off } });
});

test('failed grant registration leaves control off', async () => {
  const f = await fixture();

  f.control.failGrant = true;
  expect((await f.request(true)).ok).toBe(false);
  expect(await f.status()).toMatchObject({ state: { control: off } });
});

test('cross-origin pending and observed ABA navigation revoke control synchronously', async () => {
  const f = await fixture();
  const pending = gate();

  f.control.beforePoll = () => pending.promise;
  await f.request(true);
  f.updated.emit(1, { url: 'https://other.test/' });
  f.updated.emit(1, { url: 'https://source.test/page' });
  pending.release();
  expect(await f.status()).toMatchObject({ state: { control: off } });
});

test('a command that expires on its way to the extension is refused before any injection', async () => {
  const f = await fixture();

  await f.queue({ type: 'snapshot' });
  // The poll's answer arrives once the command's nine seconds are up, as over a slow network.
  f.control.afterPoll = async () => {
    f.control.afterPoll = async () => {};
    setSystemTime(Date.now() + CONTROL_COMMAND_MS);
  };
  await f.request(true);
  await f.arrived('control-result');
  expect(f.injections).toHaveLength(0);
  expect(f.results).toMatchObject([
    { output: { type: 'error', code: 'refused' }, acknowledged: false },
  ]);
});

test('a command with a different grant is never injected', async () => {
  const f = await fixture();

  await f.queue({ type: 'snapshot' });
  f.control.foreignGrant = true;
  await f.request(true);
  await f.arrived('control-revoke');
  expect(f.injections).toHaveLength(0);
  expect(await f.status()).toMatchObject({ state: { control: { enabled: false } } });
});

test('revocation during final permission lookup prevents the DOM dispatch', async () => {
  const f = await fixture();

  await f.queue({ type: 'snapshot' });
  await f.request(true);
  f.state.onPermission = async () => {
    f.state.onPermission = async () => {};
    await f.request(false);
  };
  await f.arrived('control-revoke');
  expect(f.injections).toHaveLength(0);
});

test('inactive bound tabs can inspect while active-tab screenshot rules remain unchanged', async () => {
  const f = await fixture();
  const tab = f.tabs.get(1);

  if (!tab) throw new Error('Missing fixture tab');

  tab.active = false;
  await f.queue({ type: 'snapshot' });
  await f.request(true);
  await f.arrived('control-result');
  expect(f.injections).toHaveLength(1);
  expect(f.results[0]?.output.type).toBe('text');
  await f.request(false);
  await f.arrived('control-revoke');
  await f.queue({ type: 'screenshot' });
  await f.request(true);
  await f.arrived('control-result', 2);
  expect(f.results[1]?.output).toEqual({ type: 'error', code: 'refused' });
  expect(f.state.screenshotCount).toBe(0);
  expect(f.requests).toHaveLength(0);
});

test('a closed or different conversation rejects queued commands before injection', async () => {
  const f = await fixture();

  await f.queue({ type: 'snapshot' });
  await f.request(true);
  f.state.conversation = { key: 'chat:other', title: 'Other conversation' };
  await f.arrived('control-result');
  expect(f.results[0]?.output).toEqual({ type: 'error', code: 'refused' });
  expect(f.injections).toHaveLength(0);
});

test('off during screenshot preparation prevents captureVisibleTab', async () => {
  const f = await fixture();
  const stopped = gate();

  await f.queue({ type: 'screenshot' });
  f.state.onSnapshot = async () => {
    await f.request(false);
    stopped.release();
  };
  await f.request(true);
  await stopped.promise;
  await f.arrived('control-revoke');
  // The fake Chrome answers within microtasks, so a capture that was going to start has by now.
  await nextTurn();
  expect(f.state.screenshotCount).toBe(0);
  expect(f.results).toHaveLength(0);
  expect(await f.status()).toMatchObject({ state: { control: off } });
});

test('agent screenshots are results, never draft captures or messages', async () => {
  const f = await fixture();

  f.state.screenshotImage = screenshotFixture();
  await f.queue({ type: 'screenshot' });
  await f.request(true);
  await f.arrived('control-result');
  expect(f.results[0]?.output).toMatchObject({ type: 'image', mimeType: 'image/png' });
  expect(f.requests).toHaveLength(0);
});

test('mutation UUIDs are never replayed after an unknown Chrome response', async () => {
  const f = await fixture();

  jest.useFakeTimers();
  await f.queue({ type: 'snapshot' });
  await f.request(true);
  await advance(0);
  await f.arrived('control-result');
  f.control.failScript = true;
  f.control.duplicate = true;

  const click = await f.queue({ type: 'click', node: crypto.randomUUID() });

  await advance(CONTROL_POLL_MS);
  await f.arrived('control-result', 2);
  expect(await click.outcome).toEqual({ type: 'error', code: 'uncertain' });
  // The broker hands the click out again at the next poll, with nothing new to send.
  await advance(CONTROL_POLL_MS);
  await f.arrived('control-result', 3);
  expect(f.injections.filter((request) => request.action.type === 'click')).toHaveLength(1);
  expect(f.polls.filter(({ command }) => command !== null).map(({ command }) => command)).toEqual([
    f.polls[0]?.command,
    f.polls[1]?.command,
    f.polls[1]?.command,
  ]);
  expect(f.results.slice(1).map(({ output }) => output)).toEqual([
    { type: 'error', code: 'uncertain' },
    { type: 'error', code: 'uncertain' },
  ]);
});

const renewals = (f: ReturnType<typeof controlFixture>) =>
  f.polls.filter(({ renew }) => renew).length;

// Fake time with a command held in executeScript, as an alert() holds it in a real page.
const stalled = async () => {
  const f = await fixture();
  const injected = gate();
  const stall = gate();

  jest.useFakeTimers();
  await f.queue({ type: 'snapshot' });
  f.control.beforeScript = async () => {
    injected.release();
    await stall.promise;
  };
  await f.request(true);
  await advance(0);
  await injected.promise;

  return { f, stall };
};

test('a stalled command keeps control, and a command queued meanwhile still runs', async () => {
  const { f, stall } = await stalled();

  // Fifteen seconds is the whole lease, and outlasts the stalled command's own deadline.
  for (let renewal = 1; renewal <= 3; renewal++) {
    await advance(CONTROL_POLL_MS);
    await f.arrived('control-poll', renewal + 1);
  }

  expect(renewals(f)).toBe(3);
  await advance(2000);

  // The stalled command's nine seconds ran out at the broker, so another may go out.
  const queued = await f.queue({ type: 'snapshot' });

  await advance(3000);
  await f.arrived('control-poll', 5);
  expect(renewals(f)).toBe(4);
  expect(await f.status()).toMatchObject({ state: { control: { enabled: true } } });
  f.control.beforeScript = async () => {};
  stall.release();
  // The stalled command's late result is refused, and the queued one goes at the next poll.
  await f.arrived('control-result');
  await advance(CONTROL_POLL_MS);
  await f.arrived('control-result', 2);

  expect(f.results.map(({ acknowledged }) => acknowledged)).toEqual([false, true]);
  expect(await queued.outcome).toMatchObject({ type: 'text' });
  expect(f.polls.filter(({ command }) => command !== null)).toMatchObject([
    { renew: false, command: f.results[0]?.id },
    { renew: false, command: f.results[1]?.id },
  ]);
  expect(await f.status()).toMatchObject({ state: { control: { enabled: true, error: null } } });
});

test('one renewal runs at a time, and renewals stop with control', async () => {
  const { f, stall } = await stalled();
  const renewing = gate();
  const held = gate();

  f.control.beforePoll = async (renew) => {
    if (!renew) return;

    renewing.release();
    await held.promise;
  };
  await advance(CONTROL_POLL_MS);
  await renewing.promise;
  // Another interval passes with the renewal held, short of the lease running out.
  await advance(CONTROL_POLL_MS + 4000);

  const released = Date.now();

  f.control.beforePoll = async () => {};
  held.release();
  await f.arrived('control-poll', 2);
  await advance(CONTROL_POLL_MS);
  await f.arrived('control-poll', 3);
  // The next renewal waited for the held one's answer: none went out while it was held.
  expect(f.polls.map(({ renew }) => renew)).toEqual([false, true, true]);
  expect(f.polls[2]?.at).toBeGreaterThanOrEqual(released + CONTROL_POLL_MS);

  const before = f.grantId;

  await f.request(false);
  await advance(4 * CONTROL_POLL_MS);
  stall.release();
  // A renewal still running for the old grant would reach the broker before the new grant's poll.
  await f.request(true);
  await advance(0);
  await f.arrived('control-poll', 4);
  expect(f.grantId).not.toBe(before);
  expect(f.polls[3]).toMatchObject({ renew: false, grantId: f.grantId });
});
