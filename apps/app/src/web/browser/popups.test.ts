import { expect, it } from 'bun:test';

import { frameReplyScript, openerFrames, pageMessage, viewPreload } from './popups';
import type { FrameMessage, OpenerFrame } from './popups';

const AUTH = 'https://auth.test';
const FRAME = `${AUTH}/__/auth/iframe?apiKey=key&appName=app`;

type PageWindow = Record<string, unknown> & { opener?: unknown };

const navigatorWhen = (acting: () => boolean) => ({
  userActivation: Object.create({
    get isActive() {
      return acting();
    },
  }) as { isActive: boolean },
});

const loadPage = (url: string, frames?: OpenerFrame[], page: Partial<PageWindow> = {}) => {
  const sent: unknown[] = [];
  const location = new URL(url);
  const document = { querySelectorAll: () => [] };

  const window: PageWindow = {
    origin: location.origin,
    frames: { length: 0 },
    open: () => null,
    navigator: navigatorWhen(() => true),
    __electrobunSendToHost: (message: unknown) => sent.push(structuredClone(message)),
    ...page,
  };

  window.top = window;
  new Function('window', 'location', 'document', viewPreload(frames))(window, location, document);

  const run = (script: string) => new Function('window', 'location', script)(window, location);

  return { window, sent, run };
};

type FrameProxy = {
  location: { href: string; origin: string };
  postMessage: (data: unknown, targetOrigin: string, transfer?: unknown[]) => void;
};

type FrameList = ArrayLike<FrameProxy>;

const isFrameList = (value: unknown): value is FrameList =>
  Boolean(value && typeof value === 'object' && 'length' in value);

const HANDLER = `${AUTH}/__/auth/handler`;

const openHandler = (url = HANDLER) => {
  const page = loadPage(url, openerFrames(HANDLER, [FRAME, 'https://elsewhere.test/frame', null]));
  const opener = page.window.opener;
  const list = opener && typeof opener === 'object' && 'frames' in opener ? opener.frames : null;

  if (!isFrameList(list)) throw new Error('The opener has no frames.');

  return { ...page, frames: list };
};

const sentFrameMessage = (sent: unknown[]) => {
  const message = pageMessage(sent.at(-1));

  if (message?.type !== 'visor:frame-message') throw new Error('No frame message was sent.');

  return message satisfies FrameMessage;
};

it("shows a popup's page its opener's frames, each only to a page of the frame's origin", () => {
  const { frames } = openHandler();

  expect(frames).toHaveLength(3);
  expect({ ...frames[0]?.location }).toEqual({ href: FRAME, origin: AUTH });

  expect(() => frames[1]?.location).toThrow('Blocked a frame');
  expect(() => frames[2]?.location).toThrow('Blocked a frame');

  const elsewhere = openHandler('https://accounts.test/signin').frames;

  expect(() => elsewhere[0]?.location).toThrow('Blocked a frame');
});

it("answers a frame message's port at once, relays the message, and hands the frame's reply back", async () => {
  const { sent, frames, run } = openHandler();
  const channel = new MessageChannel();
  const received: unknown[] = [];

  const next = () =>
    new Promise<void>((resolve) => {
      channel.port1.onmessage = ({ data }: MessageEvent<unknown>) => {
        received.push(data);
        resolve();
      };
    });

  const data = { eventType: 'sendAuthEvent', eventId: '7', data: { storageKey: 'key:app' } };
  const acked = next();
  const posted = performance.now();

  frames[0]?.postMessage(data, AUTH, [channel.port2]);
  await acked;

  // Firebase's handler waits 50 ms for this.
  expect(performance.now() - posted).toBeLessThan(50);
  expect(received).toEqual([
    { status: 'ack', eventId: '7', eventType: 'sendAuthEvent', response: null },
  ]);

  const message = sentFrameMessage(sent);

  expect(message).toMatchObject({ frame: 0, origin: AUTH, targetOrigin: AUTH, data });

  const done = next();

  run(frameReplyScript(message, { status: 'done', eventId: '7', response: [] }));
  await done;
  expect(received.at(-1)).toEqual({ status: 'done', eventId: '7', response: [] });
  channel.port1.close();
});

it('speaks for no site from a page with an opaque origin, whatever its address says', () => {
  const { window, sent } = loadPage(HANDLER, openerFrames(HANDLER, [FRAME]), { origin: 'null' });
  const opener = window.opener as Pick<FrameProxy, 'postMessage'> & { frames: FrameList };
  const channel = new MessageChannel();

  expect(() => opener.frames[0]?.location).toThrow('Blocked a frame');
  opener.frames[0]?.postMessage({ eventType: 'sendAuthEvent' }, AUTH, [channel.port2]);
  opener.postMessage({ type: 'signed-in' }, AUTH);
  expect(sent).toEqual([]);
  channel.port1.close();
});

it('takes one message port to a frame and nothing else, and passes no port to the opener', () => {
  const { window, sent, frames } = openHandler();
  const [frame, other] = [frames[0], frames[1]];
  const first = new MessageChannel();
  const second = new MessageChannel();
  const before = sent.length;

  expect(() => frame?.postMessage({}, AUTH, [new ArrayBuffer(8)])).toThrow(
    'Visor passes only plain data',
  );
  expect(() => frame?.postMessage({}, AUTH, [first.port2, second.port2])).toThrow(
    'Visor passes only plain data',
  );

  const opener = window.opener as Pick<FrameProxy, 'postMessage'>;

  expect(() => opener.postMessage({}, AUTH, [first.port2])).toThrow('Visor passes only plain data');

  other?.postMessage({}, 'https://elsewhere.test', [first.port2]);
  expect(sent).toHaveLength(before);
  first.port1.close();
  second.port1.close();
});

it("snapshots the opener's frames when it opens a popup, by their elements where cross-origin or still loading", () => {
  const crossOrigin = {
    get location(): never {
      throw new DOMException('Blocked', 'SecurityError');
    },
  };

  const sameOrigin = { location: { href: 'https://app.test/inner' } };
  const loading = { location: { href: 'about:blank' } };
  const sent: unknown[] = [];
  const location = new URL('https://app.test/login');

  const document = {
    querySelectorAll: () => [
      { contentWindow: crossOrigin, src: FRAME },
      { contentWindow: loading, src: `${AUTH}/loading` },
    ],
  };

  const window: PageWindow = {
    origin: location.origin,
    frames: {
      length: 4,
      0: crossOrigin,
      1: sameOrigin,
      2: { location: { href: 'about:blank' } },
      3: loading,
    },
    open: () => null,
    navigator: navigatorWhen(() => true),
    __electrobunSendToHost: (message: unknown) => sent.push(message),
  };

  window.top = window;
  new Function('window', 'location', 'document', viewPreload())(window, location, document);
  (window.open as (url: string) => unknown)(`${AUTH}/__/auth/handler`);

  expect(pageMessage(sent.at(-1))).toMatchObject({
    type: 'visor:window-open',
    url: `${AUTH}/__/auth/handler`,
    frames: [FRAME, 'https://app.test/inner', null, `${AUTH}/loading`],
  });
});

it('a page opens a tab only while the owner is acting on it', () => {
  const sent: unknown[] = [];
  const native: unknown[] = [];
  const location = new URL('https://app.test/login');
  const document = { querySelectorAll: () => [] };

  const page = (navigator: object) => {
    const window: PageWindow = {
      origin: location.origin,
      frames: { length: 0 },
      open: (...args: unknown[]) => {
        native.push(args[0]);

        return null;
      },
      navigator,
      __electrobunSendToHost: (message: unknown) => sent.push(message),
    };

    window.top = window;
    new Function('window', 'location', 'document', viewPreload())(window, location, document);

    return { navigator, open: window.open as (url: string) => unknown };
  };

  const idle = page(navigatorWhen(() => false));

  idle.open(`${AUTH}/again`);
  Object.defineProperty(idle.navigator, 'userActivation', { value: { isActive: true } });
  idle.open(`${AUTH}/claimed`);
  page({}).open(`${AUTH}/unknown`);

  expect(native).toEqual([`${AUTH}/again`, `${AUTH}/claimed`, `${AUTH}/unknown`]);
  expect(sent.map(pageMessage).filter((message) => message?.type === 'visor:window-open')).toEqual(
    [],
  );
});

it('refuses a frame message too large to relay or naming a frame past the last', () => {
  const message = {
    type: 'visor:frame-message' as const,
    doc: 'd'.repeat(32),
    origin: AUTH,
    targetOrigin: AUTH,
    frame: 0,
    reply: 'b'.repeat(32),
    data: 'x'.repeat(100),
  };

  expect(pageMessage(message)).toEqual(message);
  expect(pageMessage({ ...message, data: 'x'.repeat(60_001) })).toBeUndefined();
  // oxlint-disable-next-line visor/comments -- CJK characters are three UTF-8 bytes
  // Few characters, but each takes three bytes in the request.
  expect(pageMessage({ ...message, data: '界'.repeat(20_000) })).toBeUndefined();
  expect(pageMessage({ ...message, frame: 50 })).toBeUndefined();
});
