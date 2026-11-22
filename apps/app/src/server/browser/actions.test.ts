import { afterEach, expect, setSystemTime, test } from 'bun:test';

import type { Harness } from '@earendil-works/pi-durable';
import type { DevServer } from '@visor/shared/dev-servers';
import { WorkflowControlError } from '@visor/shared/responses';

import { PaneRefusedError } from '@/server/link/pane';
import type { Engine } from '@/server/workflow/engine';

import { createBrowserActions, sharedDevServers } from './actions';
import type { DesktopBrowsers } from './desktop';
import { MAC, paneBrowser, type PaneCall, relayedPanesFixture } from './relay/link.fixture';

afterEach(() => {
  setSystemTime();
});

const SERVER: DevServer = {
  port: 5173,
  url: 'http://localhost:5173/',
  title: 'Aperture',
  command: 'node',
};

test('panes polling close together share one look at the ports, and look again after it', async () => {
  let looks = 0;

  const devServers = sharedDevServers(async () => {
    looks += 1;

    return [SERVER];
  });

  const page = () => new AbortController().signal;

  setSystemTime(new Date('2026-11-13T09:00:00.000Z'));
  expect(await devServers(page())).toEqual([SERVER]);
  expect(await devServers(page())).toEqual([SERVER]);
  expect(looks).toBe(1);

  setSystemTime(new Date('2026-11-13T09:00:05.000Z'));
  expect(await devServers(page())).toEqual([SERVER]);
  expect(looks).toBe(2);
});

test('a page that goes away stops waiting, and the look still answers the next one', async () => {
  const look = Promise.withResolvers<DevServer[]>();
  let looks = 0;

  const devServers = sharedDevServers(() => {
    looks += 1;

    return look.promise;
  });

  const gone = new AbortController();
  const first = devServers(gone.signal);
  const next = devServers(new AbortController().signal);

  gone.abort(new Error('The page went away.'));
  look.resolve([SERVER]);

  await expect(first).rejects.toThrow('The page went away.');
  expect(await next).toEqual([SERVER]);
  expect(looks).toBe(1);
});

// A chat in Cake's page in the Mac's window, with no window of Cake's own.
const relayedActions = (answer: (call: PaneCall) => unknown) => {
  const { panes, calls } = relayedPanesFixture(answer);

  const noWindow = {
    available: () => false,
    stop: () => {},
  } as unknown as DesktopBrowsers;

  panes.connect(MAC);

  const actions = createBrowserActions({
    harness: {} as Harness,
    engine: { conversationFor: async () => ({ id: 7 }) } as unknown as Engine,
    tools: { desktopBrowsers: noWindow, relayedPanes: panes },
  });

  return { actions, calls, panes };
};

test("the globe opens the chat's pane on the computer whose window shows it, and its tabs follow", async () => {
  const { actions, calls, panes } = relayedActions((call) =>
    call.operation === 'tab' ? { browser: null } : { browser: paneBrowser() },
  );

  await actions.openBrowser('chat');
  expect(panes.get('7')).toMatchObject({
    partition: paneBrowser().partition,
    host: { name: 'Mac' },
  });

  expect(
    await actions.frameMessage('chat', {} as never, AbortSignal.timeout(1000)),
  ).toBeUndefined();
  await expect(actions.pickInBrowser('chat', 'view', AbortSignal.timeout(1000))).rejects.toThrow(
    "Picking doesn't work in a pane on another computer yet.",
  );

  await actions.browserTab(
    'chat',
    { action: 'close', tab: paneBrowser().id },
    AbortSignal.timeout(1000),
  );
  expect(calls.map((call) => call.operation)).toEqual(['open', 'tab']);
  expect(panes.holds('7')).toBe(false);
});

test("the owner hears to turn the setting on when that computer's pane is off", async () => {
  const { actions } = relayedActions(() => {
    throw new PaneRefusedError({ code: 'off' });
  });

  const failure = actions.openBrowser('chat');

  await expect(failure).rejects.toBeInstanceOf(WorkflowControlError);
  await expect(failure).rejects.toThrow(
    "Turn on Let linked instances use this Mac's browser pane in that computer's Settings.",
  );
});
