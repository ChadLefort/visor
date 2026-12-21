import * as z from 'zod/mini';

import { frameTree, openCdp } from './cdp';
import type { CdpTargetHandle } from './cdp';
import { postInFrame, topFrame } from './frames';
import type { FrameSend } from './frames';

const AttachedSchema = z.object({
  sessionId: z.string(),
  targetInfo: z.object({ type: z.literal('iframe'), url: z.string() }),
});

// Chrome reports a frame's address without its fragment, which a page's own list may keep.
const sameAddress = (one: string | undefined, other: string) =>
  one?.split('#')[0] === other.split('#')[0];

type Delivery = { found: false } | { found: true; reply: unknown };

export const deliverInFrame = async (
  page: CdpTargetHandle,
  url: string,
  origin: string,
  data: unknown,
  { signal, until }: { signal: AbortSignal; until: number },
): Promise<Delivery> => {
  const cdp = await openCdp(page, signal);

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
