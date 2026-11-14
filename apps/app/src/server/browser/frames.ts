import { type Cdp, connect, record } from './cdp';

/** How long a frame has to answer, inside the 2 s a DevTools command gets. */
const REPLY_MS = 1500;

/** The least time worth posting with: Firebase's frame answers after a round trip to its page. */
const MIN_REPLY_MS = 500;

/** What the answer takes to come back over DevTools once the frame has given it. */
const RETURN_MS = 200;

/**
 * Too little of the budget is left for the frame to answer, so nothing was posted: a message the
 * popup gets no reply for is sent again, and would reach the frame twice.
 */
export class TooLate extends Error {}

/** Sends a DevTools command to the target that holds a frame. */
export type FrameSend = (
  method: Parameters<Cdp['send']>[0],
  params?: Record<string, unknown>,
) => Promise<unknown>;

type Frame = { id: string; url: string };

const frameOf = (value: unknown): Frame | undefined => {
  const frame = value && typeof value === 'object' ? record(value) : {};

  return typeof frame.id === 'string' && typeof frame.url === 'string'
    ? { id: frame.id, url: frame.url }
    : undefined;
};

// The frame posts to itself from a world its page can't reach, so the page's listener gets a real
// message from its own origin, with a port only this script holds. An acknowledgement is skipped:
// the popup's page sent its own in time.
const selfPost = (origin: string, data: unknown, wait: number) => `new Promise((resolve) => {
  if (location.origin !== ${JSON.stringify(origin)}) return resolve(undefined);
  const channel = new MessageChannel();
  const timer = setTimeout(() => resolve(undefined), ${wait});
  channel.port1.onmessage = ({ data }) => {
    if (data && data.status === 'ack') return;
    clearTimeout(timer);
    channel.port1.close();
    resolve(JSON.stringify(data));
  };
  window.postMessage(${JSON.stringify(data) ?? 'undefined'}, location.origin, [channel.port2]);
})`;

/**
 * Posts `data` inside a frame whose page is at `origin`, as the frame's own message, and returns the
 * first reply on its port that isn't an acknowledgement, or nothing. The frame's answer has to be
 * back by `until`, a time in ms, or nothing is posted.
 */
export const postInFrame = async (
  send: FrameSend,
  frame: Frame,
  origin: string,
  data: unknown,
  until = Number.POSITIVE_INFINITY,
) => {
  if (URL.parse(frame.url)?.origin !== origin) return undefined;

  const world = record(
    await send('Page.createIsolatedWorld', { frameId: frame.id, worldName: 'visor-frame-message' }),
  );

  const wait = Math.min(REPLY_MS, until - Date.now() - RETURN_MS);

  if (wait < MIN_REPLY_MS) throw new TooLate();

  const evaluated = record(
    await send('Runtime.evaluate', {
      expression: selfPost(origin, data, Math.round(wait)),
      contextId: world.executionContextId,
      awaitPromise: true,
      returnByValue: true,
    }),
  );

  const value = evaluated.result && record(evaluated.result).value;

  return typeof value === 'string' ? (JSON.parse(value) as unknown) : undefined;
};

/** The page in a target's top frame, as a frame from another site is its own target. */
export const topFrame = async (send: FrameSend) =>
  frameOf(record(record(await send('Page.getFrameTree')).frameTree).frame);

/**
 * The real origin of the page in a target's top frame, read from a world its scripts can't reach.
 * A page its server sandboxed has an opaque one, "null", whatever its address says.
 */
export const pageOrigin = async (send: FrameSend) => {
  const frame = await topFrame(send);

  if (!frame) return undefined;

  const world = record(
    await send('Page.createIsolatedWorld', { frameId: frame.id, worldName: 'visor-page-origin' }),
  );

  const evaluated = record(
    await send('Runtime.evaluate', {
      expression: 'self.origin',
      contextId: world.executionContextId,
      returnByValue: true,
    }),
  );

  const value = evaluated.result && record(evaluated.result).value;

  return typeof value === 'string' ? value : undefined;
};

// Chrome reports a frame's address without its fragment, which a page's own list may keep.
const sameAddress = (one: unknown, other: string) =>
  typeof one === 'string' && one.split('#')[0] === other.split('#')[0];

/** The frame's answer, or that the page has no frame at that address. */
type Delivery = { found: false } | { found: true; reply: unknown };

/**
 * Delivers `data` inside the frame at `url` in a page, as a message from the frame's own `origin`.
 * A frame from another site is a target of its own, attached with flat sessions; one from the
 * page's own site shares the page's.
 */
export const deliverInFrame = async (
  page: URL,
  url: string,
  origin: string,
  data: unknown,
  { signal, until }: { signal: AbortSignal; until: number },
): Promise<Delivery> => {
  const cdp = await connect(page, signal);

  try {
    const attached: string[] = [];

    cdp.on('Target.attachedToTarget', ({ sessionId, targetInfo }) => {
      const info = targetInfo && typeof targetInfo === 'object' ? record(targetInfo) : {};

      if (typeof sessionId === 'string' && info.type === 'iframe' && sameAddress(info.url, url))
        attached.push(sessionId);
    });
    // Chrome attaches the page's frames before it answers.
    await cdp.send('Target.setAutoAttach', {
      autoAttach: true,
      waitForDebuggerOnStart: false,
      flatten: true,
    });

    const [sessionId] = attached;

    if (sessionId) {
      const send: FrameSend = (method, params) => cdp.send(method, params, sessionId);
      const frame = await topFrame(send);

      return frame
        ? { found: true, reply: await postInFrame(send, frame, origin, data, until) }
        : { found: false };
    }

    const tree = record(record(await cdp.send('Page.getFrameTree')).frameTree);
    const children = Array.isArray(tree.childFrames) ? tree.childFrames : [];

    const frame = children
      .map((child: unknown) => frameOf(child && typeof child === 'object' && record(child).frame))
      .find((child) => sameAddress(child?.url, url));

    return frame
      ? { found: true, reply: await postInFrame(cdp.send, frame, origin, data, until) }
      : { found: false };
  } finally {
    cdp.close();
  }
};
