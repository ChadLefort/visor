import { useEffect, useState } from 'react';
import type { RefObject } from 'react';

export const useActive = (ref: RefObject<Element | null>) => {
  const [active, setActive] = useState(false);

  useEffect(() => {
    const element = ref.current;

    if (!element) return;

    // The band across the middle third of the viewport; a scene is active while it crosses it.
    const observer = new IntersectionObserver(
      (entries) => setActive(Boolean(entries.at(-1)?.isIntersecting)),
      {
        rootMargin: '-35% 0px -35% 0px',
      },
    );

    observer.observe(element);

    return () => observer.disconnect();
  }, [ref]);

  return active;
};
