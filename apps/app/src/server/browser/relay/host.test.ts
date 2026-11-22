import { afterEach, expect, test } from 'bun:test';
import { crc32, deflateSync } from 'node:zlib';

import type { PaneSeen } from '@visor/shared/browser-pane-check';
import { PANE_OPERATIONS } from '@visor/shared/browser-pane-relay';
import { LINKED_PARTITION } from '@visor/shared/browser-partition';
import { eventually } from '@visor/testing/eventually.fixture';

import { SCREENSHOT_BYTES } from '@/server/browser/page';

import { createLentPanes } from './host';
import { CAKE, fakeLink, fakePane, MAC, OTHER } from './pane.fixture';
import { linkedPartition } from './partition';

const stops: (() => void)[] = [];

afterEach(() => {
  for (const stop of stops.splice(0)) stop();
});

const SITE = 'https://example.com/form';

const setup = ({ on = true } = {}) => {
  const links = fakeLink();
  const settings = { linkedBrowserPane: on };
  let seen = (_report: PaneSeen) => {};
  const pane = fakePane(MAC, (report) => seen(report));

  stops.push(pane.stop);

  const host = createLentPanes({
    endpoint: pane.endpoint,
    origin: MAC,
    readSettings: async () => settings,
    link: links.link,
    checkWaitMs: 300,
  });

  seen = host.seen;

  const signal = () => AbortSignal.timeout(20_000);

  const callerOf = (url: string) => {
    const caller = links.link.keyedCaller(links.headers(url));

    if (!caller) throw new Error(`${url} isn't a member.`);

    return caller;
  };

  const cake = callerOf(CAKE);

  // The window mounts a view for the tab Cake's board shows, as Cake's page does.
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

  return { host, pane, links, settings, cake, callerOf, signal, opened };
};

const reply = <T>(answer: { reply: T } | { refusal: unknown } | undefined) => {
  if (!answer || !('reply' in answer))
    throw new Error(`Expected a reply, got ${JSON.stringify(answer)}.`);

  return answer.reply;
};

test("a view in the chat's own partition is admitted once, and every page operation works on it", async () => {
  const { host, pane, cake, signal, opened } = setup();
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
  ).toBe('filled text field');
  expect(
    reply(
      await host.serve('navigate', cake, { ...page, url: 'https://example.com/next' }, signal()),
    ).text,
  ).toContain('navigation requested');
  expect(view.url).toBe('https://example.com/next');

  const shot = reply(await host.serve('screenshot', cake, page, signal()));

  expect(shot).toMatchObject({ mimeType: 'image/png', width: 1, height: 1 });
  expect(shot.image.startsWith('iVBORw0KGgo')).toBe(true);

  // A second open reuses the admitted view without asking the host again.
  reply(await host.serve('open', cake, { conversation: 'chat-a', url: SITE }, signal()));
  expect(pane.checks).toEqual([view.id]);
});

test('a marked view the host never reports is left untouched, and open ends in pane-missing', async () => {
  const { pane, opened } = setup();

  pane.behaviour.report = () => {};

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
    linkedPartition(OTHER, 'chat-a'),
    'persist:visor-_general',
    'persist:visor-ap-1234',
    null,
  ]) {
    const { opened } = setup();

    expect((await opened(partition)).answer).toEqual({ refusal: { code: 'pane-missing' } });
  }
});

test('only the first report for a nonce, made while the backend waits, counts', async () => {
  const late = setup();

  late.pane.behaviour.report = (view, nonce) => {
    setTimeout(() => late.host.seen({ nonce, view: view.view, partition: view.partition }), 600);
  };

  expect((await late.opened()).answer).toEqual({ refusal: { code: 'pane-missing' } });

  const twice = setup();

  twice.pane.behaviour.report = (view, nonce) => {
    twice.host.seen({ nonce, view: view.view, partition: 'persist:visor-_general' });
    twice.host.seen({ nonce, view: view.view, partition: view.partition });
  };

  expect((await twice.opened()).answer).toEqual({ refusal: { code: 'pane-missing' } });

  // Nobody waits for this one, so nothing happens.
  twice.host.seen({ nonce: '0'.repeat(32), view: 1, partition: linkedPartition(CAKE, 'chat-a') });
});

test('the report alone decides, even when the check navigation itself fails', async () => {
  const { pane, opened } = setup();

  pane.behaviour.checkAnswer = 'error';

  expect('reply' in (await opened()).answer!).toBe(true);
});

test("another pane's screen is not this chat's", async () => {
  const { host, pane, cake, callerOf, signal, opened } = setup();
  const { view } = await opened();
  const own = pane.mount('mac-tab', 'persist:visor-_general');

  own.url = 'https://example.com/mac';

  for (const screen of [own.id, view.id]) {
    const other = screen === own.id ? cake : callerOf(OTHER);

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
  const { host, cake, signal, opened } = setup();
  const { view } = await opened();

  for (const url of ['file:///etc/hosts', 'http://127.0.0.1:9433/json', 'http://localhost:3141/']) {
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
  const { host, pane, cake, signal, opened } = setup();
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
  const { host, cake, signal, opened } = setup();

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
  const { host, pane, cake, signal, opened } = setup();
  const { view } = await opened();

  pane.behaviour.screenshot = 'A'.repeat(SCREENSHOT_BYTES);

  expect(
    await host.serve('screenshot', cake, { conversation: 'chat-a', screen: view.id }, signal()),
  ).toEqual({ refusal: { code: 'refused', reason: 'too-large' } });
});

test('with the setting off every operation answers off', async () => {
  const { host, cake, signal } = setup({ on: false });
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
  const { host, settings } = setup();

  expect(await host.address()).toBe(MAC);

  settings.linkedBrowserPane = false;

  expect(await host.address()).toBeUndefined();

  const alone = createLentPanes({
    endpoint: 'http://127.0.0.1:9',
    origin: MAC,
    readSettings: async () => ({ linkedBrowserPane: true }),
    link: { view: () => ({ linked: false }) },
  });

  expect(await alone.address()).toBeUndefined();
});

test('a member that leaves the link loses its panes on the next call', async () => {
  const { host, links, cake, callerOf, signal, opened } = setup();

  await opened();
  links.members.splice(links.members.indexOf(CAKE), 1);
  reply(await host.serve('list', callerOf(OTHER), { conversation: 'chat-a' }, signal()));
  links.members.push(CAKE);

  expect(reply(await host.serve('list', cake, { conversation: 'chat-a' }, signal()))).toEqual({
    pages: [],
  });
});

test("a tab the window adds is admitted only in the chat's partition", async () => {
  const { host, pane, cake, signal, opened } = setup();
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
  const { host, cake, signal, opened } = setup();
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
  const { host, cake, signal, opened } = setup();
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

const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const length = Buffer.alloc(4);
  const sum = Buffer.alloc(4);

  length.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc32(body));

  return Buffer.concat([length, body, sum]);
};

// A page of noise, which no PNG under the transcript's limit can hold, as a busy page's can't.
const noisyPng = (size: number) => {
  const header = Buffer.alloc(13);
  let seed = 7;

  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 2, 0, 0, 0], 8);

  const rows = Buffer.alloc(size * (size * 3 + 1));

  for (let index = 0; index < rows.length; index += 1) {
    seed = (Math.imul(seed, 1_103_515_245) + 12_345) >>> 0;
    rows[index] = index % (size * 3 + 1) === 0 ? 0 : seed >>> 24;
  }

  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ]).toString('base64');
};

test('a page too busy for a PNG the link carries comes back as a JPEG that fits', async () => {
  const { host, pane, cake, signal, opened } = setup();
  const { view } = await opened();

  // 700px fits the transcript's cap as a PNG but not the link's; 1000px fits neither until shrunk.
  for (const size of [700, 1000]) {
    pane.behaviour.screenshot = noisyPng(size);

    const shot = reply(
      await host.serve('screenshot', cake, { conversation: 'chat-a', screen: view.id }, signal()),
    );

    expect(shot.mimeType).toBe('image/jpeg');
    expect(PANE_OPERATIONS.screenshot.response.safeParse(shot).success).toBe(true);
  }
});
