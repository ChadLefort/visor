import { glowAt } from '@visor/brand/dither/glow';
import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

import { readColors } from './colors';
import { keepPainted } from './keep-painted';

const paint = (canvas: HTMLCanvasElement, eye: { x: number; y: number; radius: number }) => {
  const context = canvas.getContext('2d');
  const { width, height } = canvas;

  if (!context) return;

  const color = readColors(canvas);
  const inks = { accent: color('--accent'), dim: color('--dim') };
  const image = context.createImageData(width, height);
  const span = Math.max(width * 0.6, height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const dot = glowAt(x, y, { ...eye, span });

      if (dot) image.data.set([...inks[dot.ink], dot.strength * 255], (y * width + x) * 4);
    }
  }

  context.putImageData(image, 0, 0);
};

export const Glow = ({ from }: { from: RefObject<HTMLElement | null> }) => {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;

    if (!canvas) return;

    return keepPainted(canvas, (dot) => {
      const eye = from.current?.getBoundingClientRect();
      const around = canvas.getBoundingClientRect();

      if (!eye) return;

      paint(canvas, {
        x: (eye.left + eye.width / 2 - around.left) / dot,
        y: (eye.top + eye.height / 2 - around.top) / dot,
        radius: eye.width / 2 / dot,
      });
    });
  }, [from]);

  return <canvas ref={ref} className="glow" aria-hidden="true" />;
};
