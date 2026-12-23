import './picture.css';

import { useEffect, useRef, useState } from 'react';

import { useReducedMotion } from '../motion/useClock';
import { appShot } from './app-shots';
import type { Screen } from './app-shots';
import { shareAt, uncoverer } from './uncover';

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
  screen,
  theme,
  alt,
  seen,
}: {
  screen: Screen;
  theme: string;
  alt: string;
  seen: boolean;
}) => {
  const ref = useRef<HTMLImageElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const still = useReducedMotion();
  const [settled, setSettled] = useState<string>();
  const { src, width, height } = appShot(screen, theme);
  const sharp = still ? src : settled;

  useEffect(() => {
    if (!seen || still || !ref.current || !canvas.current) return;

    return play(canvas.current, ref.current, () => setSettled(src));
  }, [seen, src, still]);

  return (
    <div className="picture">
      {sharp && sharp !== src && (
        <img key={sharp} src={sharp} alt="" width={width} height={height} />
      )}
      <img
        key={src}
        ref={ref}
        className={sharp === src ? '' : 'coming'}
        src={src}
        alt={alt}
        loading="lazy"
        width={width}
        height={height}
      />
      {sharp !== src && <canvas ref={canvas} className="picture-uncovered" aria-hidden="true" />}
    </div>
  );
};
