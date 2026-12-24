import {
  BoxSchema,
  MAX_PICK_HTML,
  PICK_MEASURE,
  PickedElementSchema,
} from '@visor/shared/browser/browser-pick';
import type { BrowserPick } from '@visor/shared/browser/browser-pick';
import * as z from 'zod/mini';

import { captureScreenshot, openCdp, parseReply, resolveNode } from './cdp';
import type { Cdp, CdpTargetHandle } from './cdp';

/** Screenshots arrive base64 encoded on the same socket, so the picker gets more room. */
const PICK_BYTES = 24_000_000;

const PICK_TIMEOUT_MS = 5 * 60_000;

const MARGIN = 24;

const HIGHLIGHT = {
  showInfo: true,
  showStyles: true,
  contentColor: { r: 111, g: 168, b: 220, a: 0.66 },
  paddingColor: { r: 147, g: 196, b: 125, a: 0.55 },
  borderColor: { r: 255, g: 229, b: 153, a: 0.66 },
  marginColor: { r: 246, g: 178, b: 107, a: 0.66 },
};

const MeasuredSchema = z.object({
  result: z.object({
    value: z.object({
      element: z.optional(PickedElementSchema),
      rect: z.optional(BoxSchema),
      viewport: BoxSchema,
      url: z.string(),
      title: z.string(),
    }),
  }),
});

type Measured = z.output<typeof MeasuredSchema>['result']['value'];

const InspectedSchema = z.object({ backendNodeId: z.number() });

const measure = async (cdp: Cdp, objectId?: string) => {
  const reply = objectId
    ? await cdp.send('Runtime.callFunctionOn', {
        objectId,
        functionDeclaration: PICK_MEASURE,
        arguments: [{ value: MAX_PICK_HTML }],
        returnByValue: true,
      })
    : await cdp.send('Runtime.evaluate', {
        expression: `(${PICK_MEASURE}).call(null, ${MAX_PICK_HTML})`,
        returnByValue: true,
      });

  return parseReply(MeasuredSchema, reply).result.value;
};

const clipFor = ({ rect, viewport }: Measured) => {
  if (!rect) return { ...viewport };

  const left = Math.max(rect.x - MARGIN, viewport.x);
  const top = Math.max(rect.y - MARGIN, viewport.y);
  const right = Math.min(rect.x + rect.width + MARGIN, viewport.x + viewport.width);
  const bottom = Math.min(rect.y + rect.height + MARGIN, viewport.y + viewport.height);

  return {
    x: left,
    y: top,
    width: Math.max(1, right - left),
    height: Math.max(1, bottom - top),
  };
};

const screenshot = async (cdp: Cdp, measured: Measured): Promise<BrowserPick> => {
  const clip = clipFor(measured);

  const data = await captureScreenshot(cdp.send, { clip: { ...clip, scale: 1 } });

  const { rect, element } = measured;

  return {
    kind: element ? 'element' : 'view',
    url: measured.url,
    title: measured.title,
    image: data,
    size: { width: clip.width, height: clip.height },
    ...(rect
      ? {
          box: {
            x: rect.x - clip.x,
            y: rect.y - clip.y,
            width: rect.width,
            height: rect.height,
          },
        }
      : {}),
    ...(element ? { element } : {}),
  };
};

export const captureView = async (target: CdpTargetHandle, signal: AbortSignal) => {
  const cdp = await openCdp(target, signal, { maxBytes: PICK_BYTES });

  try {
    return await screenshot(cdp, await measure(cdp));
  } finally {
    cdp.close();
  }
};

type Picked = { backendNodeId: number } | 'cancelled';

// Chrome reports the click, or the owner pressing Escape in the page; leaving cancels too, even
// before the picker was on, and so does losing the connection.
const untilPicked = (cdp: Cdp, signal: AbortSignal) =>
  new Promise<Picked>((resolve) => {
    const done = (picked: Picked) => {
      signal.removeEventListener('abort', abandon);
      resolve(picked);
    };

    const abandon = () => done('cancelled');

    if (signal.aborted) {
      abandon();

      return;
    }

    cdp.onClose(abandon);

    cdp.on('Overlay.inspectNodeRequested', (params) => {
      const inspected = InspectedSchema.safeParse(params);

      if (inspected.success) done(inspected.data);
    });
    cdp.on('Overlay.inspectModeCanceled', abandon);
    signal.addEventListener('abort', abandon, { once: true });
  });

export const pickElement = async (target: CdpTargetHandle, signal: AbortSignal) => {
  // Its own lifetime, so turning the picker off still works after the request goes away.
  const connection = new AbortController();
  const waiting = AbortSignal.any([signal, AbortSignal.timeout(PICK_TIMEOUT_MS)]);
  const cdp = await openCdp(target, connection.signal, { maxBytes: PICK_BYTES });

  try {
    await cdp.send('DOM.enable');
    await cdp.send('Overlay.enable');
    await cdp.send('Overlay.setInspectMode', { mode: 'searchForNode', highlightConfig: HIGHLIGHT });

    let picking = true;

    cdp.on('DOM.documentUpdated', () => {
      if (!picking || waiting.aborted) return;

      void cdp
        .send('Overlay.setInspectMode', { mode: 'searchForNode', highlightConfig: HIGHLIGHT })
        .catch(() => {});
    });

    const picked = await untilPicked(cdp, waiting);

    picking = false;

    await cdp.send('Overlay.setInspectMode', { mode: 'none' }).catch(() => {
      // The target can disappear before its inspection overlay is cleared.
    });

    if (picked === 'cancelled') return undefined;

    const objectId = await resolveNode(cdp.send, { backendNodeId: picked.backendNodeId });

    if (objectId === undefined) throw new Error('The picked element is gone.');

    return await screenshot(cdp, await measure(cdp, objectId));
  } finally {
    cdp.close();
    connection.abort();
  }
};
