import { afterEach, expect, test, vi } from 'bun:test';

import { LINKED_PARTITION } from '@visor/shared/browser/browser-partition';
import { eventually } from '@visor/testing/eventually.fixture';

import { createDesktopBrowsers } from '~/server/browser/desktop';
import { SCREENSHOT_BYTES } from '~/server/browser/page';
import { noisyPng } from '~/server/images/png.fixture';

import { createLentPanes } from './host';
import { CAKE, MAC, STUDIO } from './link.fixture';
import { PANE_CHECK_WAIT_MS } from './pane-check';
import type { PaneSeen } from './pane-check';
import { fakeLink, fakePane, fixtureResolve, REBOUND } from './pane.fixture';
import { linkedPartition } from './partition';

const stops: (() => Promise<void> | void)[] = [];

afterEach(async () => {
  vi.useRealTimers();

  for (const stop of stops.splice(0)) await stop();
});

// oxlint-disable-next-line visor/comments -- Bun's fake clock also stops Bun.sleep and AbortSignal.timeout
// Bun's fake clock also stops Bun.sleep and AbortSignal.timeout, which opening a pane polls with,
// so it starts only once the check's connection to the view is open. Date stays real, since the
// polling loops measure their deadlines with it.
const fakeCheckTimers = () => vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });

const SITE = 'https://example.com/form';

const setup = async ({ on = true } = {}) => {
  const links = await fakeLink();
  const settings = { linkedBrowserPane: on };
  let seen = (_report: PaneSeen) => {};
  const pane = fakePane(MAC, (report) => seen(report));

  stops.push(pane.stop, links.link.close);

  const host = createLentPanes({
    desktop: createDesktopBrowsers(pane.endpoint),
    origin: MAC,
    readSettings: async () => settings,
    link: links.link,
    resolve: fixtureResolve,
  });

  seen = host.seen;

  const signal = () => AbortSignal.timeout(20_000);

  const cake = links.caller(CAKE);

  const opened = async (
    partition: string | null = linkedPartition(CAKE, 'chat-a'),
    url: string | undefined = SITE,
  ) => {
    const opening = host.serve(
      'open',
      cake,
      { conversation: 'chat-a', ...(url ? { url } : {}) },
      signal(),
    );

    const browser = await eventually(async () => {
      const state = await host.serve('state', cake, { conversations: ['chat-a'] }, signal());

      return state && 'reply' in state ? state.reply.browsers['chat-a'] : undefined;
    });

    const view = pane.mount(browser.active, partition);

    return { answer: await opening, view };
  };

  return { host, pane, links, settings, cake, callerOf: links.caller, signal, opened };
};

const reply = <T>(answer: { reply: T } | { refusal: unknown } | undefined) => {
  if (!answer || !('reply' in answer)) {
    throw new Error(`Expected a reply, got ${JSON.stringify(answer)}.`);
  }

  return answer.reply;
};

test("a view in the chat's own partition is admitted once, and every page operation works on it", async () => {
  const { host, pane, cake, signal, opened } = await setup();
  const { answer, view } = await opened();
  const { browser, screen } = reply(answer);

  expect(browser.partition).toBe(linkedPartition(CAKE, 'chat-a'));
  expect(LINKED_PARTITION.test(browser.partition)).toBe(true);
  expect(screen).toBe(view.id);
  expect(view.url).toBe(SITE);

  const page = { conversation: 'chat-a', screen: view.id };

  expect(reply(await host.serve('list', cake, { conversation: 'chat-a' }, signal()))).toEqual({
    pages: [{ screen: view.id, url: SITE }],
  });

  const { text } = reply(await host.serve('snapshot', cake, page, signal()));

  expect(text).toContain('button "Save" [e1]');
  expect(reply(await host.serve('click', cake, { ...page, node: 'e1' }, signal())).text).toContain(
    'clicked',
  );
  expect(
    reply(await host.serve('type', cake, { ...page, node: 'e1', text: 'hello' }, signal())).text,
  ).toBe('filled button "Save"');
  expect(
    reply(
      await host.serve('navigate', cake, { ...page, url: 'https://example.com/next' }, signal()),
    ).text,
  ).toBe('loaded https://example.com/next');
  expect(view.url).toBe('https://example.com/next');

  const shot = reply(await host.serve('screenshot', cake, page, signal()));

  expect(shot).toMatchObject({ mimeType: 'image/png', width: 1, height: 1 });
  expect(shot.image.startsWith('iVBORw0KGgo')).toBe(true);

  reply(await host.serve('open', cake, { conversation: 'chat-a', url: SITE }, signal()));
  expect(pane.checks).toEqual([view.id]);
});

test('a marked view the host never reports is left untouched, and open ends in pane-missing', async () => {
  const { pane, opened } = await setup();

  pane.behaviour.connected = fakeCheckTimers;
  pane.behaviour.report = () => vi.advanceTimersByTime(PANE_CHECK_WAIT_MS);

  const { answer, view } = await opened();

  expect(answer).toEqual({ refusal: { code: 'pane-missing' } });
  expect(pane.checks).toEqual([view.id]);
  expect(view.url).toBe('about:blank');
  expect(pane.commands.filter((command) => command.view === view.id).map((c) => c.method)).toEqual([
    'Page.navigate',
  ]);
});

test('a view made in any other partition is never admitted, whatever its title says', async () => {
  for (const partition of [
    linkedPartition(CAKE, 'chat-b'),
    linkedPartition(STUDIO, 'chat-a'),
    'persist:visor-_general',
    'persist:visor-ap-1234',
    null,
  ]) {
    const { opened } = await setup();
    const { answer, view } = await opened(partition);

    expect(answer).toEqual({ refusal: { code: 'pane-missing' } });
    expect(view.url).toBe('about:blank');
  }
});

test('only the first report for a nonce, made while the backend waits, counts', async () => {
  const late = await setup();

  late.pane.behaviour.connected = fakeCheckTimers;
  late.pane.behaviour.report = (view, nonce) => {
    vi.advanceTimersByTime(PANE_CHECK_WAIT_MS);
    late.host.seen({ nonce, view: view.view, partition: view.partition });
  };

  expect((await late.opened()).answer).toEqual({ refusal: { code: 'pane-missing' } });
  vi.useRealTimers();

  const twice = await setup();

  twice.pane.behaviour.report = (view, nonce) => {
    twice.host.seen({ nonce, view: view.view, partition: 'persist:visor-_general' });
    twice.host.seen({ nonce, view: view.view, partition: view.partition });
  };

  expect((await twice.opened()).answer).toEqual({ refusal: { code: 'pane-missing' } });

  twice.host.seen({ nonce: '0'.repeat(32), view: 1, partition: linkedPartition(CAKE, 'chat-a') });
});

test('the report alone decides, even when the check navigation itself fails', async () => {
  const { pane, opened } = await setup();

  pane.behaviour.checkAnswer = 'error';

  expect('reply' in (await opened()).answer).toBe(true);
});

test("another pane's screen is not this chat's", async () => {
  const { host, pane, cake, callerOf, signal, opened } = await setup();
  const { view } = await opened();
  const own = pane.mount('mac-tab', 'persist:visor-_general');

  own.url = 'https://example.com/mac';

  for (const screen of [own.id, view.id]) {
    const other = screen === own.id ? cake : callerOf(STUDIO);

    expect(
      await host.serve('snapshot', other, { conversation: 'chat-a', screen }, signal()),
    ).toEqual({
      refusal: { code: 'not-found' },
    });
  }

  expect(
    await host.serve('snapshot', cake, { conversation: 'chat-b', screen: view.id }, signal()),
  ).toEqual({
    refusal: { code: 'not-found' },
  });
});

test('local addresses never open, and a page that moved to loopback is out of reach', async () => {
  const { host, cake, signal, opened } = await setup();
  const { view } = await opened();

  for (const url of [
    'file:///etc/hosts',
    'http://127.0.0.1:9433/json',
    'http://localhost:3141/',
    `http://${REBOUND}:3141/`,
  ]) {
    expect(await host.serve('open', cake, { conversation: 'chat-a', url }, signal())).toEqual({
      refusal: { code: 'refused', reason: 'address' },
    });
    expect(
      await host.serve(
        'navigate',
        cake,
        { conversation: 'chat-a', screen: view.id, url },
        signal(),
      ),
    ).toEqual({
      refusal: { code: 'refused', reason: 'address' },
    });
  }

  view.url = 'http://127.0.0.1:3141/';

  expect(
    await host.serve('snapshot', cake, { conversation: 'chat-a', screen: view.id }, signal()),
  ).toEqual({
    refusal: { code: 'not-found' },
  });
});

test("the page's refusals and stale numbers come back as reasons", async () => {
  const { host, pane, cake, signal, opened } = await setup();
  const { view } = await opened();
  const page = { conversation: 'chat-a', screen: view.id };

  expect(await host.serve('click', cake, { ...page, node: 'e1' }, signal())).toEqual({
    refusal: { code: 'refused', reason: 'stale' },
  });

  reply(await host.serve('snapshot', cake, page, signal()));
  pane.behaviour.answer = 'secret';

  expect(await host.serve('type', cake, { ...page, node: 'e1', text: 'x' }, signal())).toEqual({
    refusal: { code: 'refused', reason: 'secret' },
  });

  pane.behaviour.answer = 'something-else';

  expect(await host.serve('click', cake, { ...page, node: 'e1' }, signal())).toEqual({
    refusal: { code: 'failed' },
  });
});

test("a tab that isn't the chat's is not found", async () => {
  const { host, cake, signal, opened } = await setup();

  await opened();

  expect(
    await host.serve(
      'tab',
      cake,
      { conversation: 'chat-a', action: 'select', tab: 'not-a-tab' },
      signal(),
    ),
  ).toEqual({ refusal: { code: 'not-found' } });
});

test("a screenshot past Chrome's limit comes back as too large", async () => {
  const { host, pane, cake, signal, opened } = await setup();
  const { view } = await opened();

  pane.behaviour.screenshot = 'A'.repeat(SCREENSHOT_BYTES);

  expect(
    await host.serve('screenshot', cake, { conversation: 'chat-a', screen: view.id }, signal()),
  ).toEqual({ refusal: { code: 'refused', reason: 'too-large' } });
});

test('with the setting off every operation answers off', async () => {
  const { host, cake, signal } = await setup({ on: false });
  const page = { conversation: 'chat-a', screen: 'view-1' };

  const answers = await Promise.all([
    host.serve('open', cake, { conversation: 'chat-a' }, signal()),
    host.serve('state', cake, { conversations: ['chat-a'] }, signal()),
    host.serve('tab', cake, { conversation: 'chat-a', action: 'select', tab: 'x' }, signal()),
    host.serve('close', cake, { conversation: 'chat-a' }, signal()),
    host.serve('list', cake, { conversation: 'chat-a' }, signal()),
    host.serve('navigate', cake, { ...page, url: SITE }, signal()),
    host.serve('snapshot', cake, page, signal()),
    host.serve('screenshot', cake, page, signal()),
    host.serve('click', cake, { ...page, node: 'e1' }, signal()),
    host.serve('type', cake, { ...page, node: 'e1', text: 'x' }, signal()),
  ]);

  for (const answer of answers) expect(answer).toEqual({ refusal: { code: 'off' } });
});

test('the address is where this instance is in the link, only while it lends its pane', async () => {
  const { host, settings } = await setup();

  expect(await host.address()).toBe(MAC);

  settings.linkedBrowserPane = false;

  expect(await host.address()).toBeUndefined();

  const alone = createLentPanes({
    desktop: createDesktopBrowsers('http://127.0.0.1:9'),
    origin: MAC,
    readSettings: async () => ({ linkedBrowserPane: true }),
    link: { view: () => ({ linked: false }) },
  });

  expect(await alone.address()).toBeUndefined();
});

test('a member that leaves the link loses its panes on the next call', async () => {
  const { host, links, cake, callerOf, signal, opened } = await setup();

  await opened();
  await links.remove(CAKE);
  reply(await host.serve('list', callerOf(STUDIO), { conversation: 'chat-a' }, signal()));
  await links.rejoin(CAKE);

  expect(reply(await host.serve('list', cake, { conversation: 'chat-a' }, signal()))).toEqual({
    pages: [],
  });
});

test("a tab the window adds is admitted only in the chat's partition", async () => {
  const { host, pane, cake, signal, opened } = await setup();
  const { answer, view } = await opened();
  const { browser } = reply(answer);

  const add = (tab: string) =>
    host.serve('tab', cake, { conversation: 'chat-a', action: 'add', tab }, signal());

  const stranger = `${browser.id}-0000000a`;

  pane.mount(stranger, 'persist:visor-_general');

  expect(await add(stranger)).toEqual({ refusal: { code: 'pane-missing' } });

  const added = `${browser.id}-0000000b`;
  const tab = pane.mount(added, linkedPartition(CAKE, 'chat-a'));

  expect(reply(await add(added)).browser?.active).toBe(added);

  tab.url = 'https://example.com/second';

  expect(
    reply(await host.serve('list', cake, { conversation: 'chat-a' }, signal())).pages.map(
      (page) => page.screen,
    ),
  ).toEqual([view.id, tab.id]);
});

test("a tab that moved to this computer's own pages shows no address or title", async () => {
  const { host, cake, signal, opened } = await setup();
  const { view } = await opened();

  view.url = 'http://127.0.0.1:3141/settings';
  view.title = 'Visor settings';

  const { browsers } = reply(
    await host.serve('state', cake, { conversations: ['chat-a'] }, signal()),
  );

  expect(browsers['chat-a']?.tabs).toEqual([
    { id: browsers['chat-a']?.active, url: '', title: '' },
  ]);
});

test('a navigate turned down for its address still makes the earlier numbers stale', async () => {
  const { host, cake, signal, opened } = await setup();
  const { view } = await opened();
  const page = { conversation: 'chat-a', screen: view.id };

  reply(await host.serve('snapshot', cake, page, signal()));

  expect(
    await host.serve('navigate', cake, { ...page, url: 'http://127.0.0.1:3141/' }, signal()),
  ).toEqual({
    refusal: { code: 'refused', reason: 'address' },
  });
  expect(await host.serve('click', cake, { ...page, node: 'e1' }, signal())).toEqual({
    refusal: { code: 'refused', reason: 'stale' },
  });
});

test('a page whose PNG fits a transcript but not the link comes back as a JPEG that does', async () => {
  const { host, pane, cake, signal, opened } = await setup();
  const { view } = await opened();

  Object.assign(pane.behaviour, { screenshot: noisyPng(700), side: 700 });

  const shot = reply(
    await host.serve('screenshot', cake, { conversation: 'chat-a', screen: view.id }, signal()),
  );

  expect(shot.mimeType).toBe('image/jpeg');
});
