import { evaluate, FrameSchema, frameTree, isolatedWorld } from './cdp';
import type { Cdp, Frame } from './cdp';

/** How long a frame has to answer, inside the 2 s a DevTools command gets. */
const REPLY_MS = 1500;

/** The least time worth posting with: Firebase's frame answers after a round trip to its page. */
const MIN_REPLY_MS = 500;

const RETURN_MS = 200;

/**
 * Too little of the budget is left for the frame to answer, so nothing was posted: a message the
 * popup gets no reply for is sent again, and would reach the frame twice.
 */
export class TooLate extends Error {}

export type FrameSend = (
  method: Parameters<Cdp['send']>[0],
  params?: Record<string, unknown>,
) => Promise<unknown>;

const evaluatedText = async (send: FrameSend, params: Record<string, unknown>) => {
  const value = await evaluate(send, params);

  return typeof value === 'string' ? value : undefined;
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

export const postInFrame = async (
  send: FrameSend,
  frame: Frame,
  origin: string,
  data: unknown,
  until = Number.POSITIVE_INFINITY,
) => {
  if (URL.parse(frame.url)?.origin !== origin) return undefined;

  const contextId = await isolatedWorld(send, frame.id, 'visor-frame-message');
  const wait = Math.min(REPLY_MS, until - Date.now() - RETURN_MS);

  if (wait < MIN_REPLY_MS) throw new TooLate();

  const value = await evaluatedText(send, {
    expression: selfPost(origin, data, Math.round(wait)),
    contextId,
    awaitPromise: true,
    returnByValue: true,
  });

  return value === undefined ? undefined : (JSON.parse(value) as unknown);
};

export const topFrame = async (send: FrameSend) => FrameSchema.parse((await frameTree(send)).frame);

/**
 * The real origin of the page in a target's top frame, read from a world its scripts can't reach.
 * A page its server sandboxed has an opaque one, "null", whatever its address says.
 */
export const pageOrigin = async (send: FrameSend) => {
  const frame = await topFrame(send);

  if (!frame) return undefined;

  return evaluatedText(send, {
    expression: 'self.origin',
    contextId: await isolatedWorld(send, frame.id, 'visor-page-origin'),
    returnByValue: true,
  });
};
