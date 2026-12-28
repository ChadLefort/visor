import { INLINE_ARTIFACT, InlineReportSchema } from '@visor/shared/chats/artifacts';
import type { RefObject } from 'react';
import { useEffect, useEffectEvent, useState } from 'react';
import * as z from 'zod/mini';

import { recentShapes } from '~/web/shared/remembered-heights';

const SETTLED_MS = 300;

const heights = recentShapes(
  'visor:artifacts:inline-heights',
  z.object({ key: z.string(), height: z.number() }),
);

const shownHeight = (height: number = INLINE_ARTIFACT.startHeight) =>
  Math.min(height, INLINE_ARTIFACT.maxHeight);

export const heldHeight = (src: string) =>
  shownHeight(heights.store.getState().shapes.find(({ key }) => key === src)?.height);

type InlineReport = z.infer<typeof InlineReportSchema>[typeof INLINE_ARTIFACT.message];

type Size = { height: number; wide: boolean };

export const useInlineReport = (
  frame: RefObject<HTMLIFrameElement | null>,
  src: string,
  onHeight: (height: number) => void,
) => {
  const [size, setSize] = useState<Size>();
  const [held] = useState(() => heldHeight(src));

  const onReport = useEffectEvent((element: HTMLIFrameElement, report: InlineReport) => {
    if ('height' in report) {
      setSize(report);
      onHeight(shownHeight(report.height));
    } else if ('back' in report) {
      element.dispatchEvent(new WheelEvent('wheel', { deltaY: -report.back, bubbles: true }));
    } else if (document.activeElement === element) {
      element.closest<HTMLElement>('[tabindex="0"]')?.focus({ preventScroll: true });
    }
  });

  useEffect(() => {
    const onMessage = ({ source, data }: MessageEvent<unknown>) => {
      const element = frame.current;

      if (!source || !element || source !== element.contentWindow) return;

      const report = InlineReportSchema.safeParse(data).data?.[INLINE_ARTIFACT.message];

      if (report) onReport(element, report);
    };

    addEventListener('message', onMessage);

    return () => removeEventListener('message', onMessage);
  }, [frame]);

  const height = size?.height;

  useEffect(() => {
    if (height === undefined) return;

    const keep = setTimeout(() => heights.remember({ key: src, height }), SETTLED_MS);

    return () => clearTimeout(keep);
  }, [src, height]);

  const tooTall = height !== undefined && height > INLINE_ARTIFACT.maxHeight;

  return {
    reported: size !== undefined,
    tooTall,
    cut: tooTall || size?.wide === true,
    // oxlint-disable-next-line visor/comments -- CSS viewport units follow the frame's height
    // A page of 100vh would come back taller each time if it started at the height it last had.
    frameHeight: shownHeight(size?.height),
    held: size ? undefined : held,
  };
};
