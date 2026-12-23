import './picture.css';

import { useEffect, useRef, useState } from 'react';

import { DotCanvas } from '../dither/DotCanvas';
import type { Scene } from '../dither/DotCanvas';
import { useReducedMotion } from '../motion/useClock';
import { cellsOf } from './cells';
import { cellsIn, DEVELOPED, developer, frontsAt } from './develop';

export interface Shot {
  id: string;
  alt: string;
  file: { src: string; width: number; height: number };
}

const play = (canvas: HTMLCanvasElement, image: HTMLImageElement, done: () => void) => {
  let frame = 0;

  const start = async () => {
    await image.decode();

    const { columns, rows } = cellsIn(image);
    const draw = developer(canvas, image, cellsOf(image, columns, rows));
    const began = performance.now();

    frame = requestAnimationFrame(function tick(now) {
      const elapsed = Math.max(0, now - began) / 1000;

      draw(frontsAt(elapsed));

      if (elapsed < DEVELOPED) frame = requestAnimationFrame(tick);
      else done();
    });
  };

  frame = requestAnimationFrame(() => {
    start().catch(done);
  });

  return () => cancelAnimationFrame(frame);
};

export const Picture = ({
  shots,
  shown,
  seen,
  edge,
}: {
  shots: readonly Shot[];
  shown: string | undefined;
  seen: boolean;
  edge: Scene;
}) => {
  const ref = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const still = useReducedMotion();
  const [settled, setSettled] = useState<string>();
  const sharp = still ? shown : settled;

  useEffect(() => {
    const image = ref.current?.querySelector<HTMLImageElement>(`[data-shot="${shown}"]`);

    if (!seen || still || !shown || !image || !canvas.current) return;

    return play(canvas.current, image, () => setSettled(shown));
  }, [seen, shown, still]);

  return (
    <div ref={ref} className="picture" data-seen={seen || still}>
      <DotCanvas className="picture-edge" scene={edge} />
      {shots.map(({ id, alt, file }) => (
        <img
          key={id}
          data-shot={id}
          className={id === sharp ? 'sharp' : ''}
          src={file.src}
          alt={id === shown ? alt : ''}
          crossOrigin="anonymous"
          loading="lazy"
          width={file.width}
          height={file.height}
        />
      ))}
      {sharp !== shown && <canvas ref={canvas} className="picture-dots" aria-hidden="true" />}
    </div>
  );
};
