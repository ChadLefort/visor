import type { Frame, Page } from '@playwright/test';
import { backendCaughtUp, expect, fakeBackend, test } from '@visor/testing/browser.fixture';

import { type FrameSend, pageOrigin, postInFrame, topFrame } from '~/server/browser/frames';

import { bridgeViews } from './view-pages.fixture';

const SHOWN = '300px 40px 400px 500px';
const PARKED = '-20000px 0px 1280px 800px';

const view = (page: Page) => page.evaluate('browserViews.view()');

// Like Firebase's signInWithPopup: opens the popup, waits for its result, and watches it close.
const SIGN_IN = `
window.signIn = (path) => new Promise((resolve) => {
  const popup = window.open(path, 'firebaseAuth', 'popup,width=500,height=600');
  if (!popup) return resolve({ error: 'popup-blocked' });
  popup.focus();
  const received = [];
  addEventListener('message', (event) => {
    if (event.source !== popup) return;
    received.push({ data: event.data, origin: event.origin });
    if (event.data.type === 'ready') popup.postMessage({ type: 'ping' }, location.origin);
  });
  const poll = setInterval(() => {
    if (!popup.closed) return;
    clearInterval(poll);
    const result = received.find((item) => item.origin === location.origin && item.data.type === 'signed-in');
    resolve({ user: result ? result.data.user : null, received: received.map((item) => item.data.type) });
  }, 20);
});`;

// Like Firebase's auth handler: reports to its opener, naming the opener's origin, then closes.
// Before that, a message for another origin and one claiming another origin go nowhere.
const HANDLER = `
const elsewhere = location.origin.replace('localhost', '127.0.0.1');
window.opener.postMessage({ type: 'misdirected' }, elsewhere);
window.__electrobunSendToHost({
  type: 'visor:opener-message',
  doc: '0'.repeat(32),
  origin: elsewhere,
  targetOrigin: '*',
  data: { type: 'forged' },
});
window.opener.postMessage({ type: 'signed-in', user: 'owner' }, location.origin);
window.close();`;

// Answers its opener's message on the source and origin it came with.
const ECHO = `
addEventListener('message', (event) => {
  if (event.data.type !== 'ping') return;
  event.source.postMessage({ type: event.source === window.opener ? 'pong' : 'stranger' }, event.origin);
  window.close();
});
window.opener.postMessage({ type: 'ready' }, '*');`;

// Firebase's popup sign-in, without Google. The app's page keeps a hidden frame on the auth origin,
// which takes the sign-in's result from the popup and hands it to the app. Like Firebase 12 in a
// desktop browser, it makes the frame on the first sign-in and opens the popup while the frame
// still shows the blank page it started on.
const APP = `
const auth = location.origin.replace('localhost', '127.0.0.1');
let loaded;
window.frameLoaded = () => loaded ??= new Promise((resolve) => {
  const frame = Object.assign(document.createElement('iframe'), {
    hidden: true,
    src: auth + '/views/auth-frame?apiKey=key&appName=app',
  });
  frame.addEventListener('load', resolve);
  document.body.append(frame);
});
const received = [];
addEventListener('message', (event) => {
  if (event.origin === auth && event.data.type === 'auth-event') received.push(event.data.authEvent);
});
window.signIn = async (path) => {
  frameLoaded();
  const before = received.length;
  const popup = window.open(auth + path, 'firebaseAuth', 'popup,width=500,height=600');
  return new Promise((resolve) => {
    const poll = setInterval(() => {
      if (!popup.closed) return;
      clearInterval(poll);
      resolve(received.slice(before));
    }, 20);
  });
};`;

// Firebase's iframe: acknowledges on the port, then answers once it has checked the message came
// from its own origin for its own storage key.
const AUTH_FRAME = `
addEventListener('message', (event) => {
  const { eventType, eventId, data } = event.data ?? {};
  if (eventType !== 'sendAuthEvent') return;
  const [port] = event.ports;
  port.postMessage({ status: 'ack', eventId, eventType, response: null });
  const params = new URLSearchParams(location.search);
  const valid =
    event.origin === location.origin &&
    data?.storageKey === params.get('apiKey') + ':' + params.get('appName') &&
    Boolean(data?.authEvent);
  if (valid) parent.postMessage({ type: 'auth-event', authEvent: data.authEvent }, '*');
  port.postMessage({
    status: 'done',
    eventId,
    eventType,
    response: [valid ? { fulfilled: true, value: true } : { fulfilled: false, reason: 'Invalid origin or request' }],
  });
});`;

// Firebase's auth handler, as it runs when the provider sends the popup back: it reads the opener's
// frames once, at once, finds its own by address, and posts with a port, wanting an acknowledgement
// within 50 ms and the answer within 3 s. It sends again until one is answered or 20 s pass, then
// closes.
const AUTH_HANDLER = `
const params = new URLSearchParams(location.search);
const storageKey = params.get('apiKey') + ':' + params.get('appName');
const sendOnce = ({ frame, origin }) => new Promise((resolve, reject) => {
  const channel = new MessageChannel();
  const eventId = String(Math.floor(Math.random() * 1e20));
  const unacknowledged = setTimeout(() => reject(new Error('unsupported_event')), 50);
  let unanswered;
  channel.port1.onmessage = ({ data }) => {
    if (data.eventId !== eventId) return;
    if (data.status === 'ack') {
      clearTimeout(unacknowledged);
      unanswered = setTimeout(() => reject(new Error('timeout')), 3000);
    } else if (data.status === 'done') {
      clearTimeout(unanswered);
      resolve(data.response);
    }
  };
  const authEvent = { type: 'signInViaPopup', eventId: 'event', urlResponse: location.href };
  frame.postMessage({ eventType: 'sendAuthEvent', eventId, data: { storageKey, authEvent } }, origin, [channel.port2]);
});
const sendTo = async (target, left = 20000) => {
  const started = Date.now();
  try {
    return await sendOnce(target);
  } catch (error) {
    const spent = Date.now() - started;
    if (spent > left) throw error;
    return sendTo(target, left - spent);
  }
};
const found = [];
for (let index = 0; index < window.opener.frames.length; index++) {
  const frame = window.opener.frames[index];
  try {
    const url = new URL(frame.location.href);
    if (url.searchParams.get('apiKey') === params.get('apiKey') && url.searchParams.get('appName') === params.get('appName'))
      found.push({ frame, origin: frame.location.origin });
  } catch {}
}
window.handled = Promise.all(found.map((target) => sendTo(target))).then(
  (responses) => ({ found: found.length, responses }),
  (error) => ({ found: found.length, error: error.message }),
);
if (params.get('close') !== 'no') window.handled.then(() => window.close());`;

const PAGES = {
  '/views/sign-in': SIGN_IN,
  '/views/handler': HANDLER,
  '/views/echo': ECHO,
  '/views/app': APP,
  '/views/auth-frame': AUTH_FRAME,
  '/views/auth-handler': AUTH_HANDLER,
};

test.beforeEach(async ({ page, openFixture }) => {
  await bridgeViews(page, PAGES);
  // The fixture places its slot with inline styles.
  await openFixture(new URL('./views.fixture.ts', import.meta.url), { styles: false });
  await expect(page.locator('body[data-ready]')).toBeAttached();
});

test('parks the view when its slot is hidden or gone, rather than handing Electrobun a frame it drops', async ({
  page,
}) => {
  const placed = () =>
    page.evaluate('(() => { browserViews.place(); return browserViews.view(); })()');

  expect(await placed()).toBe(SHOWN);

  // Suspense hides a pane with display: none and keeps its effects running.
  await page.evaluate(`document.getElementById('slot').style.display = 'none'`);
  expect(await placed()).toBe(PARKED);

  await page.evaluate(`document.getElementById('slot').style.display = ''`);
  expect(await placed()).toBe(SHOWN);

  // Between the slot leaving the page and the pane's cleanup, a timer can still measure it.
  await page.evaluate(`document.getElementById('slot').remove()`);
  expect(await placed()).toBe(PARKED);
});

test('parks every view and sends its frame as the page goes away', async ({ page }) => {
  await page.evaluate('browserViews.place()');

  const left = await page.evaluate(`(() => {
    browserViews.syncs.length = 0;
    window.dispatchEvent(new PageTransitionEvent('pagehide'));
    return { view: browserViews.view(), syncs: browserViews.syncs };
  })()`);

  expect(left).toEqual({ view: PARKED, syncs: ['-20000px'] });

  // Parked just before the page goes, Electrobun's timer may not have sent that frame yet.
  await page.evaluate('browserViews.place()');
  await page.evaluate(`document.getElementById('slot').style.display = 'none'`);

  const parkedFirst = await page.evaluate(`(() => {
    browserViews.place();
    browserViews.syncs.length = 0;
    window.dispatchEvent(new PageTransitionEvent('pagehide'));
    return browserViews.syncs;
  })()`);

  expect(parkedFirst).toEqual(['-20000px']);
});

test('follows the slot when a column opens beside it and moves it without resizing it', async ({
  page,
}) => {
  await page.evaluate('browserViews.follow()');
  expect(await view(page)).toBe('600px 600px 400px 100px');

  await page.evaluate('browserViews.openColumn()');
  await expect.poll(() => view(page)).toBe('300px 600px 400px 100px');
});

// The first tab's page, on an origin of its own: the fixture's server under another name.
const openSignIn = async (page: Page, baseURL: string | undefined, path = '/views/sign-in') => {
  const url = new URL(path, baseURL);

  url.hostname = 'localhost';

  const [opener] = await Promise.all([
    page.context().waitForEvent('page'),
    page.evaluate(`browserViews.load('tab', ${JSON.stringify(url.href)})`),
  ]);

  await opener.waitForURL(url.href);

  return opener;
};

test('links a popup to the page whose window.open made it, as a sign-in popup needs', async ({
  page,
  baseURL,
}) => {
  const opener = await openSignIn(page, baseURL);

  expect(await opener.evaluate(`signIn('/views/handler?state=fixture')`)).toEqual({
    user: 'owner',
    received: ['signed-in'],
  });

  // The popup's tab closed with its page, from a view of its own kind.
  expect(await page.evaluate('browserViews.closed.length')).toBe(1);
  expect(await page.evaluate('browserViews.made()')).toBe(2);
});

test("passes an opener's message to its popup and the answer back", async ({ page, baseURL }) => {
  const opener = await openSignIn(page, baseURL);

  expect(await opener.evaluate(`signIn('/views/echo')`)).toEqual({
    user: null,
    received: ['ready', 'pong'],
  });
});

/**
 * The backend's half, as the product does it: the popup's message is delivered inside the opener's
 * frame from another site, through a DevTools session on that frame's own target.
 */
// Runs `use` with what sends DevTools commands to a page's or frame's own target.
const withTarget = async <T>(target: Page | Frame, use: (send: FrameSend) => Promise<T>) => {
  const page = 'page' in target ? target.page() : target;
  const session = await page.context().newCDPSession(target);

  const send: FrameSend = (method, params) =>
    (session.send as (name: string, args?: object) => Promise<unknown>).call(
      session,
      method,
      params,
    );

  try {
    return await use(send);
  } finally {
    await session.detach();
  }
};

// `held` is how many of the first requests the backend never answers, as when Chrome is slow.
const deliverInFrames = async (page: Page, held = 0) => {
  const requests: unknown[] = [];

  await fakeBackend(page, async (request) => {
    if (!new URL(request.url).pathname.endsWith('/browser-frame')) return undefined;

    const { frame: url, origin, data } = await request.json();

    requests.push({ frame: url, origin, data });

    if (requests.length <= held) return new Promise<never>(() => {});

    const views = page.context().pages();
    const popup = views.find((view) => view.url().startsWith(`${origin}/views/auth-handler`));

    const frame = views
      .flatMap((view) => view.frames())
      .find((candidate) => candidate.url() === url && candidate.parentFrame());

    // As the backend does: the popup's real origin, asked of its page, and the frame's.
    const sender = popup && (await withTarget(popup, pageOrigin));

    if (!frame || sender !== origin || new URL(frame.url()).origin !== origin)
      return Response.json({ reply: null });

    const reply = await withTarget(frame, async (send) => {
      const top = await topFrame(send);

      return top && (await postInFrame(send, top, origin, data));
    });

    return Response.json({ reply: reply ?? null });
  });

  return requests;
};

// The backend answers before the app's page opens.
const openApp = async (page: Page, baseURL: string | undefined, held = 0) => {
  const requests = await deliverInFrames(page, held);

  return { requests, opener: await openSignIn(page, baseURL, '/views/app') };
};

test("hands a sign-in popup's result to its opener's hidden frame from another site, as Firebase's does, through a late first answer and on the next try", async ({
  page,
  baseURL,
}) => {
  // The first answer never comes, so the handler's first wait runs out.
  const { requests, opener } = await openApp(page, baseURL, 1);

  const signIn = () => opener.evaluate(`signIn('/views/auth-handler?apiKey=key&appName=app')`);

  const result = [
    {
      type: 'signInViaPopup',
      eventId: 'event',
      urlResponse: expect.stringContaining('/views/auth-handler?apiKey=key&appName=app'),
    },
  ];

  // The first sign-in after the page loads makes the frame and a view for its popup. The pane
  // gives up on the late answer before Firebase's handler does, so its retry goes through; the
  // frame got the result from its own origin and passed it to the app, and the popup closed.
  expect(await signIn()).toEqual(result);
  expect(requests.length).toBeGreaterThanOrEqual(2);
  expect(await page.evaluate('browserViews.closed.length')).toBe(1);

  // The next reuses both, answered at once.
  const before = requests.length;

  expect(await signIn()).toEqual(result);
  expect(requests).toHaveLength(before + 1);
  expect(await page.evaluate('browserViews.closed.length')).toBe(2);
  expect(await page.evaluate('browserViews.made()')).toBe(2);
});

test("keeps a popup's page from another origin away from the opener's frame", async ({
  page,
  baseURL,
}) => {
  const { requests, opener } = await openApp(page, baseURL);
  const opening = page.context().waitForEvent('page');

  // The handler on the app's own origin, as a page that isn't the frame's would be.
  await opener.evaluate(`(async () => {
    await frameLoaded();
    window.open(location.origin + '/views/auth-handler?apiKey=key&appName=app&close=no');
  })()`);

  const popup = await opening;

  await popup.waitForURL(/auth-handler/);
  expect(await popup.evaluate('window.handled')).toEqual({ found: 0, responses: [] });

  // Named outright, the frame takes nothing from it, and a forged message isn't sent on.
  expect(
    await popup.evaluate(`(() => {
    const frame = window.opener.frames[0];
    frame.postMessage({ eventType: 'sendAuthEvent' }, '*', [new MessageChannel().port2]);
    window.__electrobunSendToHost({
      type: 'visor:frame-message',
      doc: '0'.repeat(32),
      origin: location.origin.replace('localhost', '127.0.0.1'),
      targetOrigin: '*',
      frame: 0,
      reply: '1'.repeat(32),
      data: { eventType: 'sendAuthEvent' },
    });
    return window.opener.frames.length;
  })()`),
  ).toBe(1);
  await expect(popup.evaluate('window.opener.frames[0].location.href')).rejects.toThrow(
    'Blocked a frame',
  );

  await backendCaughtUp(page);
  expect(requests).toEqual([]);
});

test("lets a sandboxed page on the frame's site neither reach the frame nor receive what's meant for that site", async ({
  page,
  baseURL,
}) => {
  const { requests, opener } = await openApp(page, baseURL);
  const opening = page.context().waitForEvent('page');

  await opener.evaluate(`(async () => {
    await frameLoaded();
    const auth = location.origin.replace('localhost', '127.0.0.1');
    window.popup = window.open(auth + '/views/auth-handler?apiKey=key&appName=app&close=no&sandbox');
  })()`);

  const popup = await opening;

  await popup.waitForURL(/auth-handler/);
  expect(await popup.evaluate('location.origin')).toContain('127.0.0.1');
  expect(await withTarget(popup, pageOrigin)).toBe('null');
  expect(await popup.evaluate('window.handled')).toEqual({ found: 0, responses: [] });

  // A message for any origin arrives; one for the site in its address doesn't.
  await popup.evaluate(
    `window.got = []; addEventListener('message', (event) => got.push(event.data))`,
  );
  await opener.evaluate(`(() => {
    const auth = location.origin.replace('localhost', '127.0.0.1');
    popup.postMessage('for the site', auth);
    popup.postMessage('for anyone', '*');
  })()`);
  await expect.poll(() => popup.evaluate('window.got')).toEqual(['for anyone']);

  await backendCaughtUp(page);
  expect(requests).toEqual([]);
});
