import { JsonObjectSchema } from '@visor/shared/wire';
import * as z from 'zod/mini';

import { connect, parseReply } from './cdp';
import type { Cdp } from './cdp';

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

const FrameSchema = z.catch(z.optional(z.object({ id: z.string(), url: z.string() })), undefined);

type Frame = NonNullable<z.output<typeof FrameSchema>>;

const FrameTreeSchema = z.object({
  frameTree: z.object({
    frame: JsonObjectSchema,
    childFrames: z.catch(
      z.array(z.catch(z.object({ frame: FrameSchema }), { frame: undefined })),
      [],
    ),
  }),
});

const WorldSchema = z.object({ executionContextId: z.number() });

const EvaluatedSchema = z.object({
  result: z.optional(z.object({ value: z.catch(z.optional(z.string()), undefined) })),
});

const AttachedSchema = z.object({
  sessionId: z.string(),
  targetInfo: z.object({ type: z.literal('iframe'), url: z.string() }),
});

const evaluatedText = async (send: FrameSend, params: Record<string, unknown>) =>
  parseReply(EvaluatedSchema, await send('Runtime.evaluate', params)).result?.value;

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

  const world = parseReply(
    WorldSchema,
    await send('Page.createIsolatedWorld', { frameId: frame.id, worldName: 'visor-frame-message' }),
  );

  const wait = Math.min(REPLY_MS, until - Date.now() - RETURN_MS);

  if (wait < MIN_REPLY_MS) throw new TooLate();

  const value = await evaluatedText(send, {
    expression: selfPost(origin, data, Math.round(wait)),
    contextId: world.executionContextId,
    awaitPromise: true,
    returnByValue: true,
  });

  return value === undefined ? undefined : (JSON.parse(value) as unknown);
};

const frameTree = async (send: FrameSend) =>
  parseReply(FrameTreeSchema, await send('Page.getFrameTree')).frameTree;

export const topFrame = async (send: FrameSend) => FrameSchema.parse((await frameTree(send)).frame);

/**
 * The real origin of the page in a target's top frame, read from a world its scripts can't reach.
 * A page its server sandboxed has an opaque one, "null", whatever its address says.
 */
export const pageOrigin = async (send: FrameSend) => {
  const frame = await topFrame(send);

  if (!frame) return undefined;

  const world = parseReply(
    WorldSchema,
    await send('Page.createIsolatedWorld', { frameId: frame.id, worldName: 'visor-page-origin' }),
  );

  return evaluatedText(send, {
    expression: 'self.origin',
    contextId: world.executionContextId,
    returnByValue: true,
  });
};

// Chrome reports a frame's address without its fragment, which a page's own list may keep.
const sameAddress = (one: string | undefined, other: string) =>
  one?.split('#')[0] === other.split('#')[0];

type Delivery = { found: false } | { found: true; reply: unknown };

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

    cdp.on('Target.attachedToTarget', (params) => {
      const target = AttachedSchema.safeParse(params);

      if (target.success && sameAddress(target.data.targetInfo.url, url)) {
        attached.push(target.data.sessionId);
      }
    });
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

    const { childFrames } = await frameTree(cdp.send);

    const frame = childFrames
      .map((child) => child.frame)
      .find((child) => sameAddress(child?.url, url));

    return frame
      ? { found: true, reply: await postInFrame(cdp.send, frame, origin, data, until) }
      : { found: false };
  } finally {
    cdp.close();
  }
};
