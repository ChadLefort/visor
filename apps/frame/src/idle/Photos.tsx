import { useEffect, useRef } from 'react';

import { photoUrl } from '../data/api';
import { useFrame } from '../data/store';
import { runSlideshow, type Slide, type Slideshow } from './slideshow';

const SHORTEST_MS = 5000;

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
 * themselves, so no swap re-renders anything. `onSlideshow` hands over the slideshow, for the swipes.
 * Paused from the quick controls, it stays on the photo it shows.
 */
export const Photos = ({
  fit,
  onSlideshow,
}: {
  fit: 'fit' | 'fill';
  onSlideshow: (slideshow: Slideshow | undefined) => void;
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
      ms: Math.max(SHORTEST_MS, photos.seconds * 1000),
      fit,
      order: photos.order,
      paused,
      box: () => ({ width: element.clientWidth, height: element.clientHeight }),
    });

    onSlideshow(slideshow);

    return () => {
      slideshow.stop();
      onSlideshow(undefined);
    };
  }, [photos, fit, paused, onSlideshow]);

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
