import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

import { readColors } from './colors';
import { speckle } from './dither';
import { spreadAt } from './spread';

const DOT = 3;

interface Source {
  x: number;
  y: number;
  radius: number;
}

const paint = (canvas: HTMLCanvasElement, { x: atX, y: atY, radius }: Source) => {
  const context = canvas.getContext('2d');
  const { width, height } = canvas;

  if (!context || !width || !height) return;

  const color = readColors(canvas);
  const accent = color('--accent');
  const dust = color('--dim');
  const image = context.createImageData(width, height);
  const span = Math.max(width * 0.6, height);

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const away = Math.hypot(x - atX, y - atY);
      const near = Math.max(0, 1 - away / span);
      const rim = Math.exp(-Math.max(0, away - radius) / (radius * 0.24));
      const star = speckle(x * 3, y * 7) > 0.9985;
      const strength = star ? 0.2 + near * 0.7 : 0.08 + near ** 1.9 * 0.44 + rim * 0.2;

      if (star || near ** 1.5 * 0.053 + rim * 0.036 > spreadAt(x, y)) {
        image.data.set(
          [...(star && speckle(y, x) < 0.5 ? dust : accent), Math.min(1, strength) * 255],
          (y * width + x) * 4,
        );
      }
    }
  }

  context.putImageData(image, 0, 0);
};

export const Glow = ({ from }: { from: RefObject<HTMLElement | null> }) => {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = ref.current;
    const box = canvas?.parentElement;

    if (!canvas || !box) return;

    const draw = () => {
      const eye = from.current?.getBoundingClientRect();
      const around = box.getBoundingClientRect();

      if (!eye) return;

      canvas.width = Math.ceil(around.width / DOT);
      canvas.height = Math.ceil(around.height / DOT);
      canvas.style.width = `${canvas.width * DOT}px`;
      canvas.style.height = `${canvas.height * DOT}px`;
      paint(canvas, {
        x: (eye.left + eye.width / 2 - around.left) / DOT,
        y: (eye.top + eye.height / 2 - around.top) / DOT,
        radius: eye.width / 2 / DOT,
      });
    };

    const resized = new ResizeObserver(draw);
    const themed = new MutationObserver(draw);

    resized.observe(box);
    themed.observe(document.documentElement, { attributeFilter: ['data-site-theme'] });

    return () => {
      resized.disconnect();
      themed.disconnect();
    };
  }, [from]);

  return <canvas ref={ref} className="glow" aria-hidden="true" />;
};
