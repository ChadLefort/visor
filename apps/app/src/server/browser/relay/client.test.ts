import { expect, test } from 'bun:test';

import { PaneMissing } from '@/server/browser/desktop';
import { PaneRefusedError } from '@/server/link/pane';

import { CAKE, MAC, paneBrowser, relayedPanesFixture, STUDIO } from './link.fixture';

const signal = () => AbortSignal.timeout(5000);

const opened = (call: { operation: string }) =>
  call.operation === 'open' ? { browser: paneBrowser(), screen: 'T1' } : {};

test('only a linked computer other than this one can offer its pane', () => {
  const { panes } = relayedPanesFixture();

  for (const address of [
    CAKE,
    'https://unlinked.example',
    'not an address',
    `${MAC}/${'x'.repeat(2048)}`,
  ])
    expect(panes.connect(address)).toBeUndefined();

  expect(panes.available()).toBe(false);
  expect(panes.placement('7')).toBeUndefined();
});

test('a chat goes to the newest window, and stays on its computer while that window is open', async () => {
  const { panes, calls } = relayedPanesFixture(opened);
  const releaseMac = panes.connect(MAC);
  const releaseStudio = panes.connect(STUDIO);

  expect(panes.placement('7')).toEqual({ url: STUDIO, name: 'Studio' });
  expect(await panes.open('7', 'https://example.com/', signal())).toBe('T1');
  expect(calls.map((call) => call.url)).toEqual([STUDIO]);

  // A window opened later doesn't take a chat that already has a pane.
  const again = panes.connect(MAC);

  expect(panes.placement('7')).toEqual({ url: STUDIO, name: 'Studio' });
  expect(panes.placement('8')).toEqual({ url: MAC, name: 'Mac' });
  expect(panes.get('7')).toEqual({ ...paneBrowser(), host: { name: 'Studio' } });

  releaseStudio?.();
  expect(panes.placement('7')).toEqual({ url: MAC, name: 'Mac' });

  releaseMac?.();
  again?.();
  expect(panes.available()).toBe(false);
  expect(panes.placement('7')).toBeUndefined();
});

test('a pane the computer no longer has drops out, and the chat can open another', async () => {
  const missing = { current: false };

  const { panes } = relayedPanesFixture((call) => {
    if (missing.current) throw new PaneRefusedError({ code: 'pane-missing' });

    return opened(call);
  });

  panes.connect(MAC);
  await panes.open('7', undefined, signal());
  missing.current = true;

  await expect(
    panes.forChat('7', { url: MAC, name: 'Mac' }).run('snapshot', { screen: 'T1' }, signal()),
  ).rejects.toBeInstanceOf(PaneMissing);
  expect(panes.get('7')).toBeUndefined();
  expect(panes.get('7')).toBeUndefined();
  await expect(panes.open('8', undefined, signal())).rejects.toBeInstanceOf(PaneMissing);
  expect(panes.get('8')).toBeUndefined();
});

test('a refresh keeps the last answer when the computer is away, and drops a pane it closed', async () => {
  const state = { answer: (): unknown => ({ browsers: { '7': paneBrowser('tab-2') } }) };

  const { panes, calls } = relayedPanesFixture((call) =>
    call.operation === 'state' ? state.answer() : opened(call),
  );

  panes.connect(MAC);
  await panes.open('7', undefined, signal());
  await panes.refresh(signal());
  expect(panes.get('7')?.id).toBe('tab-2');
  expect(calls.at(-1)).toEqual({ url: MAC, operation: 'state', body: { conversations: ['7'] } });

  state.answer = () => {
    throw new Error('The Mac is asleep.');
  };
  await panes.refresh(signal());
  expect(panes.get('7')?.id).toBe('tab-2');

  state.answer = () => ({ browsers: {} });
  await panes.refresh(signal());
  expect(panes.get('7')).toBeUndefined();
});

test('a refresh drops the panes of a computer that stopped lending its pane, or lost it', async () => {
  for (const code of ['off', 'pane-missing'] as const) {
    const refused = { current: false };

    const { panes } = relayedPanesFixture((call) => {
      if (call.operation === 'state' && refused.current) throw new PaneRefusedError({ code });

      return opened(call);
    });

    panes.connect(MAC);
    await panes.open('7', undefined, signal());
    refused.current = true;
    await panes.refresh(signal());
    expect(panes.get('7')).toBeUndefined();
  }
});

test("closing a chat's pane forgets it even when the computer doesn't answer", async () => {
  const { panes, link } = relayedPanesFixture((call) => {
    if (call.operation === 'close') throw new Error('The Mac is asleep.');

    return opened(call);
  });

  panes.connect(MAC);
  await panes.open('7', undefined, signal());
  await panes.stop('7');
  expect(panes.get('7')).toBeUndefined();

  // A computer that leaves the link keeps nothing of this instance's.
  await panes.open('8', undefined, signal());

  if (link.view.linked) link.view.members = link.view.members.filter((item) => item.url !== MAC);

  await panes.refresh(signal());
  expect(panes.get('8')).toBeUndefined();
  expect(panes.available()).toBe(false);
});

test("a pane still opening is asked about, so this instance's page can draw it before the open ends", async () => {
  const opening = Promise.withResolvers<unknown>();
  const state = { browsers: {} as Record<string, unknown> };

  const { panes } = relayedPanesFixture((call) =>
    call.operation === 'state' ? state : opening.promise,
  );

  panes.connect(MAC);

  const open = panes.open('7', 'https://example.com/', signal());

  // The computer hasn't made the pane yet, and the open goes on.
  await panes.refresh(signal());
  expect(panes.placed('7')).toBe(true);

  state.browsers = { '7': paneBrowser() };
  await panes.refresh(signal());
  expect(panes.get('7')).toMatchObject({ id: paneBrowser().id, host: { name: 'Mac' } });

  opening.resolve({ browser: paneBrowser(), screen: 'T1' });
  expect(await open).toBe('T1');
});

test('a refresh while another is still out shares it, so a slow computer gets one call at a time', async () => {
  const answer = Promise.withResolvers<unknown>();

  const { panes, calls } = relayedPanesFixture((call) =>
    call.operation === 'state' ? answer.promise : opened(call),
  );

  panes.connect(MAC);
  await panes.open('7', undefined, signal());

  const first = panes.refresh(signal());
  const second = panes.refresh(signal());

  answer.resolve({ browsers: { '7': paneBrowser('tab-2') } });
  await Promise.all([first, second]);
  expect(calls.filter((call) => call.operation === 'state')).toHaveLength(1);
  expect(panes.get('7')?.id).toBe('tab-2');
});

test("the board says when a chat's tools last drove its pane on another computer", async () => {
  const { panes } = relayedPanesFixture((call) =>
    call.operation === 'snapshot' ? { text: 'page' } : opened(call),
  );

  panes.connect(MAC);
  await panes.open('7', undefined, signal());
  expect(panes.get('7')?.driven).toBeUndefined();

  await panes.forChat('7', { url: MAC, name: 'Mac' }).run('snapshot', { screen: 'T1' }, signal());
  expect(panes.get('7')?.driven).toEqual(expect.any(Number));
});
