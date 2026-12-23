import { looseAt } from '@visor/brand/dither/glow';
import { paintGlow } from '@visor/ui/dither/paint-glow';
import { onThemePainted } from '@visor/ui/themes/cache';
import { useEffect, useRef } from 'react';

import './window-dots.css';

const DOT = 3;

const whenIdle = (run: () => void) => {
  if ('requestIdleCallback' in window) {
    const asked = requestIdleCallback(run);

    return () => cancelIdleCallback(asked);
  }

  const asked = setTimeout(run);

  return () => clearTimeout(asked);
};

export const WindowDots = () => {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = canvas.current;

    if (!element) return;

    const paint = () => paintGlow(element, looseAt);

    const cover = () => {
      const columns = Math.ceil(Math.max(innerWidth, screen.width) / DOT);
      const rows = Math.ceil(Math.max(innerHeight, screen.height) / DOT);

      if (element.width >= columns && element.height >= rows) return;

      element.width = columns;
      element.height = rows;
      element.style.width = `${columns * DOT}px`;
      element.style.height = `${rows * DOT}px`;
      paint();
    };

    const forget = whenIdle(cover);
    const unwatch = onThemePainted(paint);

    addEventListener('resize', cover);

    return () => {
      forget();
      unwatch();
      removeEventListener('resize', cover);
    };
  }, []);

  return <canvas ref={canvas} className="window-dots" width={0} height={0} aria-hidden="true" />;
};
