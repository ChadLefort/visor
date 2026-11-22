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
  expect(panes.placement('7', false)).toBeUndefined();
});

test('a chat goes to the newest window, and stays on its computer while that window is open', async () => {
  const { panes, calls } = relayedPanesFixture(opened);
  const releaseMac = panes.connect(MAC);
  const releaseStudio = panes.connect(STUDIO);

  expect(panes.placement('7', false)).toEqual({ url: STUDIO, name: 'Studio' });
  expect(await panes.open('7', 'https://example.com/', signal())).toBe('T1');
  expect(calls.map((call) => call.url)).toEqual([STUDIO]);

  // A window opened later doesn't take a chat that already has a pane.
  const again = panes.connect(MAC);

  expect(panes.placement('7', false)).toEqual({ url: STUDIO, name: 'Studio' });
  expect(panes.placement('8', false)).toEqual({ url: MAC, name: 'Mac' });
  expect(panes.get('7')).toEqual({ ...paneBrowser(), host: { name: 'Studio' } });

  // This instance's own window keeps chats that aren't on another computer.
  expect(panes.placement('8', true)).toBeUndefined();
  expect(panes.placement('7', true)).toEqual({ url: STUDIO, name: 'Studio' });

  releaseStudio?.();
  expect(panes.placement('7', false)).toEqual({ url: MAC, name: 'Mac' });

  releaseMac?.();
  again?.();
  expect(panes.available()).toBe(false);
  expect(panes.placement('7', false)).toBeUndefined();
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
    panes.run('snapshot', { conversation: '7', screen: 'T1' }, signal()),
  ).rejects.toBeInstanceOf(PaneMissing);
  expect(panes.get('7')).toBeUndefined();
  expect(panes.holds('7')).toBe(false);
  await expect(panes.open('8', undefined, signal())).rejects.toBeInstanceOf(PaneMissing);
  expect(panes.holds('8')).toBe(false);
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
  expect(panes.holds('7')).toBe(false);
});

test("closing a chat's pane forgets it even when the computer doesn't answer", async () => {
  const { panes, link } = relayedPanesFixture((call) => {
    if (call.operation === 'close') throw new Error('The Mac is asleep.');

    return opened(call);
  });

  panes.connect(MAC);
  await panes.open('7', undefined, signal());
  await panes.stop('7');
  expect(panes.holds('7')).toBe(false);

  // A computer that leaves the link keeps nothing of this instance's.
  await panes.open('8', undefined, signal());

  if (link.view.linked) link.view.members = link.view.members.filter((item) => item.url !== MAC);

  await panes.refresh(signal());
  expect(panes.holds('8')).toBe(false);
  expect(panes.available()).toBe(false);
});
