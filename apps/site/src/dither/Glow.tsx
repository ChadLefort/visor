import { glowAt } from '@visor/brand/dither/glow';
import { paintGlow } from '@visor/ui/dither/paint-glow';
import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

import { keepPainted } from './keep-painted';

export const Glow = ({ from }: { from: RefObject<HTMLElement | null> }) => {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;

    if (!canvas) return;

    return keepPainted(canvas, (dot) => {
      const eye = from.current?.getBoundingClientRect();
      const around = canvas.getBoundingClientRect();

      if (!eye) return;

      const source = {
        x: (eye.left + eye.width / 2 - around.left) / dot,
        y: (eye.top + eye.height / 2 - around.top) / dot,
        radius: eye.width / 2 / dot,
        span: Math.max(canvas.width * 0.6, canvas.height),
      };

      paintGlow(canvas, (x, y) => glowAt(x, y, source));
    });
  }, [from]);

  return <canvas ref={ref} className="glow" aria-hidden="true" />;
};
