import './picture.css';

import { useEffect, useRef, useState } from 'react';

import { useReducedMotion } from '../motion/useClock';
import { shareAt, uncoverer } from './uncover';

export interface Shot {
  id: string;
  alt: string;
  file: { src: string; width: number; height: number };
}

const play = (canvas: HTMLCanvasElement, image: HTMLImageElement, done: () => void) => {
  let frame = 0;

  const start = async () => {
    await image.decode();

    const uncover = uncoverer(canvas, image);
    const began = performance.now();

    frame = requestAnimationFrame(function tick(now) {
      const share = shareAt((now - began) / 1000);

      uncover(share);

      if (share < 1) frame = requestAnimationFrame(tick);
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
}: {
  shots: readonly Shot[];
  shown: string | undefined;
  seen: boolean;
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
    <div ref={ref} className="picture">
      {shots.map(({ id, alt, file }) => (
        <img
          key={id}
          data-shot={id}
          className={id === sharp ? 'sharp' : ''}
          src={file.src}
          alt={id === shown ? alt : ''}
          loading="lazy"
          width={file.width}
          height={file.height}
        />
      ))}
      {sharp !== shown && <canvas ref={canvas} className="picture-uncovered" aria-hidden="true" />}
    </div>
  );
};
