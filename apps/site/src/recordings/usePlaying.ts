import { FRAME } from '@visor/ui/dither/dither-eye';
import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

const once = (video: HTMLVideoElement, event: string) =>
  new Promise((resolve) => {
    video.addEventListener(event, resolve, { once: true });
  });

// oxlint-disable-next-line visor/comments -- how Safari behaves
// Safari leaves a video that hasn't played blank until it seeks to another frame than its first.
const START = 0.05;

export const moveTo = async (video: HTMLVideoElement, second: number) => {
  if (video.readyState < HTMLMediaElement.HAVE_METADATA) await once(video, 'loadedmetadata');

  const place = Math.max(second, START);

  if (video.currentTime !== place) video.currentTime = place;

  if (video.seeking) await once(video, 'seeked');
  else if (video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) await once(video, 'loadeddata');
};

export const usePlaying = ({
  ref,
  src,
  playing,
  onTime,
  onFail,
}: {
  ref: RefObject<HTMLVideoElement | null>;
  src: string | undefined;
  playing: boolean;
  onTime: ((second: number) => void) | undefined;
  onFail: (failed: boolean) => void;
}) => {
  const second = useRef(0);
  const [take, setTake] = useState(0);

  useEffect(() => {
    const video = ref.current;

    if (!src || !playing || !video) return;

    if (video.ended) second.current = 0;

    let last = 0;

    let frame = requestAnimationFrame(function tick(now) {
      frame = requestAnimationFrame(tick);

      if (now - last < FRAME || video.paused) return;

      last = now;
      second.current = video.currentTime;
      onTime?.(video.currentTime);
    });

    const play = async () => {
      await moveTo(video, second.current);
      await video.play();
    };

    // oxlint-disable-next-line visor/comments -- how Safari behaves
    // Safari refuses to play while the phone saves power.
    play().catch((error: unknown) => {
      if (error instanceof DOMException && error.name === 'NotAllowedError') onFail(true);
    });

    return () => {
      cancelAnimationFrame(frame);
      video.pause();
    };
  }, [ref, playing, src, take, onTime, onFail]);

  const startOver = () => {
    second.current = 0;
    setTake(take + 1);
  };

  return { second, take, startOver };
};
