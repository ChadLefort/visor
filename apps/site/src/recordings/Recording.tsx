import '../pictures/picture.css';

import type { ImageMetadata } from 'astro';
import { useEffect, useRef, useState } from 'react';

import { Picture } from '../pictures/Picture';
import { sweepIn } from '../pictures/sweep-in';
import { load } from './load';
import { moveTo, usePlaying } from './usePlaying';

interface Shown {
  src: string;
  take: number;
  lit: boolean;
}

interface Playing {
  src: string | undefined;
  file: ImageMetadata;
  alt: string;
  playing: boolean;
  lit?: boolean;
  onTime?: (second: number) => void;
  onEnd?: () => void;
  onFail: (failed: boolean) => void;
}

const Player = ({
  src,
  file: { width, height },
  alt,
  playing,
  lit = true,
  onTime,
  onEnd,
  onFail,
}: Playing) => {
  const ref = useRef<HTMLVideoElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const { second, take, startOver } = usePlaying({ ref, src, playing, onTime, onFail });
  const [settled, setSettled] = useState<Shown>();
  const leaving = settled && (settled.src !== src || settled.take !== take) ? settled : undefined;
  const done = settled && !leaving && settled.lit === lit;

  useEffect(() => {
    const video = ref.current;

    if (!src || !video || !canvas.current) return;

    return sweepIn(
      canvas.current,
      video,
      () => moveTo(video, video.paused ? second.current : video.currentTime),
      () => setSettled({ src, take, lit }),
    );
  }, [src, take, lit, second]);

  return (
    <div className="picture" role="img" aria-label={alt}>
      {leaving && (
        <video
          key={`${leaving.take} ${leaving.src}`}
          src={leaving.src}
          width={width}
          height={height}
          muted
          playsInline
          aria-hidden="true"
        />
      )}
      <video
        key={`${take} ${src}`}
        ref={ref}
        className={settled && !leaving ? '' : 'coming'}
        src={src}
        width={width}
        height={height}
        muted
        playsInline
        aria-hidden="true"
        preload="auto"
        data-dim={!settled?.lit}
        onEnded={onEnd ?? startOver}
        onError={() => onFail(true)}
      />
      {!done && <canvas ref={canvas} className="picture-uncovered" data-dim={!lit} />}
    </div>
  );
};

export const Recording = ({
  src,
  seen,
  resting,
  ...shown
}: Playing & { src: string; seen: boolean; resting: boolean }) => {
  const [loaded, setLoaded] = useState<string>();
  const { file, alt, lit = true, onFail } = shown;

  useEffect(() => {
    if (!seen || resting) return;

    let left = false;

    load(src).then(
      (address) => {
        if (!left) setLoaded(address);
      },
      () => {
        if (!left) onFail(true);
      },
    );

    return () => {
      left = true;
    };
  }, [src, seen, resting, onFail]);

  return resting ? (
    <Picture file={file} alt={alt} seen={seen} lit={lit} />
  ) : (
    <Player {...shown} src={loaded} />
  );
};
