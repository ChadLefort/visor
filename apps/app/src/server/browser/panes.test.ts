import { expect, test } from 'bun:test';

import { createChatPanes } from './panes';
import { MAC, paneBrowser, relayedPanesFixture, STUDIO } from './relay/link.fixture';

type Own = Parameters<typeof createChatPanes>[0];

const ownBrowser = { ...paneBrowser('own-tab'), partition: undefined };

const ownWindow = (open: boolean) =>
  ({
    available: () => open,
    get: (conversation: string) => (conversation === '9' ? ownBrowser : undefined),
  }) as unknown as Own;

const opened = (call: { operation: string }) =>
  call.operation === 'open' ? { browser: paneBrowser(), screen: 'T1' } : {};

test("a chat's pane goes to another computer only when it's there already, or this instance has no window", async () => {
  const { panes: linked } = relayedPanesFixture(opened);

  linked.connect(MAC);
  linked.connect(STUDIO);
  await linked.open('7', undefined, AbortSignal.timeout(5000));

  const own = createChatPanes(ownWindow(true), linked);

  expect(own.place('8')).toBeUndefined();
  expect(own.place('7')?.host).toEqual({ url: STUDIO, name: 'Studio' });
  expect(createChatPanes(ownWindow(false), linked).place('8')?.host).toEqual({
    url: STUDIO,
    name: 'Studio',
  });
});

test("a pane still opening on another computer keeps the chat there, even with this instance's window open", () => {
  const opening = Promise.withResolvers<unknown>();
  const { panes: linked } = relayedPanesFixture(() => opening.promise);

  linked.connect(MAC);
  void linked.open('7', 'https://example.com/', AbortSignal.timeout(5000));

  expect(createChatPanes(ownWindow(true), linked).place('7')?.host).toEqual({
    url: MAC,
    name: 'Mac',
  });
  opening.resolve({ browser: paneBrowser(), screen: 'T1' });
});

test("the board shows this instance's own pane first", async () => {
  const { panes: linked } = relayedPanesFixture(opened);

  linked.connect(MAC);
  await linked.open('9', undefined, AbortSignal.timeout(5000));

  const panes = createChatPanes(ownWindow(false), linked);

  expect(panes.get('9')).toBe(ownBrowser);
});

test('connect forwards a native debugPort to the local desktop browser registry', () => {
  const seen: (string | undefined)[] = [];

  const own = {
    available: () => seen.length > 0,
    connect: (endpoint?: string) => {
      seen.push(endpoint);

      return () => {
        seen.pop();
      };
    },
  } as unknown as Own;

  const { panes: linked } = relayedPanesFixture(opened);
  const panes = createChatPanes(own, linked);
  const release = panes.connect({ debugPort: 19_433 });

  expect(seen).toEqual(['http://127.0.0.1:19433']);
  release?.();
  expect(seen).toEqual([]);
});
