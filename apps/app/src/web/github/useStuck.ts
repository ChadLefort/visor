import { useEffect, useRef, useState } from 'react';

/**
 * Whether a `position: sticky` element is pinned, so it can show more once it is, like a pull
 * request's tabs taking its title along. It's stuck when it no longer fits fully below its own
 * `top`, which is where sticking holds it.
 */
export const useStuck = <T extends HTMLElement>() => {
  const ref = useRef<T>(null);
  const [stuck, setStuck] = useState(false);

  useEffect(() => {
    const element = ref.current;

    if (!element) return;

    const top = Number.parseFloat(getComputedStyle(element).top) || 0;

    const observer = new IntersectionObserver(
      ([entry]) => setStuck(Boolean(entry && entry.intersectionRatio < 1)),
      { rootMargin: `${-(top + 1)}px 0px 0px 0px`, threshold: 1 },
    );

    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  return { ref, stuck };
};
