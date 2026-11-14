import { type RefObject, useEffect, useState } from 'react';

/**
 * Whether a scene is the one in the middle of the screen right now. Only that scene animates, so
 * scrolling past one pauses it and the next starts.
 */
export const useActive = (ref: RefObject<Element | null>) => {
  const [active, setActive] = useState(false);

  useEffect(() => {
    const element = ref.current;

    if (!element) return;

    // The band across the middle third of the viewport; a scene is active while it crosses it.
    const observer = new IntersectionObserver(
      ([entry]) => setActive(Boolean(entry?.isIntersecting)),
      {
        rootMargin: '-35% 0px -35% 0px',
      },
    );

    observer.observe(element);

    return () => observer.disconnect();
  }, [ref]);

  return active;
};
