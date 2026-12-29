import { FRAME_PHOTO_SECONDS } from '@visor/frame-shared/wire/frame';
import { useEffect, useRef } from 'react';
import type { RefObject } from 'react';

import { photoUrl } from '../data/api';
import { useFrame } from '../data/store';
import { runSlideshow } from './slideshow';
import type { Slide, Slideshow } from './slideshow';

const slideOf = (
  element: HTMLDivElement | null,
  first: HTMLImageElement | null,
  second: HTMLImageElement | null,
): Slide | undefined =>
  element && first && second
    ? { classList: element.classList, photos: [first, second] }
    : undefined;

/**
 * The album, two stacked slides crossfading, each a photo or two portrait photos side by side.
 * React renders this once per `photos` section and fit; each swap happens on the slides
 * themselves, so no swap re-renders anything. The slideshow goes in `slideshowRef`, for the swipes.
 * A ref rather than a callback, so the idle screen rendering again, as a minute turns or its cards
 * arrive, never starts the slideshow over.
 * Paused from the quick controls, it stays on the photo it shows.
 */
export const Photos = ({
  fit,
  slideshowRef,
}: {
  fit: 'fit' | 'fill';
  slideshowRef: RefObject<Slideshow | undefined>;
}) => {
  const photos = useFrame('photos');
  const paused = useFrame('paused') === true;
  const root = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLDivElement>(null);
  const second = useRef<HTMLDivElement>(null);
  const photoA = useRef<HTMLImageElement>(null);
  const photoB = useRef<HTMLImageElement>(null);
  const photoC = useRef<HTMLImageElement>(null);
  const photoD = useRef<HTMLImageElement>(null);

  useEffect(() => {
    const one = slideOf(first.current, photoA.current, photoB.current);
    const two = slideOf(second.current, photoC.current, photoD.current);

    if (!photos || !one || !two || !root.current) return undefined;

    const element = root.current;

    const slideshow = runSlideshow({
      slides: [one, two],
      urls: photos.photos.map(({ id }) => photoUrl(id)),
      focus: photos.photos.map(({ focus }) => focus),
      ms: Math.max(FRAME_PHOTO_SECONDS.min, photos.seconds) * 1000,
      fit,
      order: photos.order,
      paused,
      box: () => ({ width: element.clientWidth, height: element.clientHeight }),
    });

    slideshowRef.current = slideshow;

    return () => {
      slideshow.stop();
      slideshowRef.current = undefined;
    };
  }, [photos, fit, paused, slideshowRef]);

  return (
    <div ref={root} className="photos" aria-hidden="true">
      <div ref={first} className="slide">
        <img ref={photoA} className="photo" alt="" />
        <img ref={photoB} className="photo" alt="" />
      </div>
      <div ref={second} className="slide">
        <img ref={photoC} className="photo" alt="" />
        <img ref={photoD} className="photo" alt="" />
      </div>
    </div>
  );
};
