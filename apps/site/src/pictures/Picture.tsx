import './picture.css';

import type { ImageMetadata } from 'astro';
import { useEffect, useRef, useState } from 'react';

import { useStill } from '../motion/useStill';
import { sweepIn } from './sweep-in';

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
  const still = useStill();
  const [settled, setSettled] = useState<{ src: string; lit: boolean }>();
  const drawn = still ? { src, lit } : settled;
  const leaving = drawn && drawn.src !== src ? drawn : undefined;
  const done = drawn?.src === src && drawn.lit === lit;

  useEffect(() => {
    const image = ref.current;

    if (!seen || still || !image || !canvas.current) return;

    return sweepIn(
      canvas.current,
      image,
      () => image.decode(),
      () => setSettled({ src, lit }),
    );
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
