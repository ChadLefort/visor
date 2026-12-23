import './picture.css';

import type { ImageMetadata } from 'astro';
import { useEffect, useRef, useState } from 'react';

import { useReducedMotion } from '../motion/useClock';
import { shareAt, uncoverer } from './uncover';

const play = (canvas: HTMLCanvasElement, image: HTMLImageElement, done: () => void) => {
  let stopped = false;
  let frame = 0;

  const start = async () => {
    await image.decode();

    if (stopped) return;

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
    start().catch(() => {
      if (!stopped) done();
    });
  });

  return () => {
    stopped = true;
    cancelAnimationFrame(frame);
  };
};

export const Picture = ({
  file: { src, width, height },
  alt,
  seen,
  lit = true,
}: {
  file: ImageMetadata;
  alt: string;
  seen: boolean;
  lit?: boolean;
}) => {
  const ref = useRef<HTMLImageElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const still = useReducedMotion();
  const [settled, setSettled] = useState<{ src: string; lit: boolean }>();
  const drawn = still ? { src, lit } : settled;
  const leaving = drawn && drawn.src !== src ? drawn : undefined;
  const done = drawn?.src === src && drawn.lit === lit;

  useEffect(() => {
    if (!seen || still || !ref.current || !canvas.current) return;

    return play(canvas.current, ref.current, () => setSettled({ src, lit }));
  }, [seen, src, lit, still]);

  return (
    <div className="picture">
      {leaving && (
        <img
          key={leaving.src}
          src={leaving.src}
          alt=""
          width={width}
          height={height}
          data-dim={!leaving.lit}
        />
      )}
      <img
        key={src}
        ref={ref}
        className={drawn && !leaving ? '' : 'coming'}
        src={src}
        alt={alt}
        loading="lazy"
        width={width}
        height={height}
        data-dim={!drawn?.lit}
      />
      {!done && (
        <canvas ref={canvas} className="picture-uncovered" aria-hidden="true" data-dim={!lit} />
      )}
    </div>
  );
};
