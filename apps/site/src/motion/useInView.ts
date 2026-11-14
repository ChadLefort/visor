import { type RefObject, useEffect, useState } from 'react';

/** Whether an element has scrolled into view; it stays true once it has, so a scene plays once. */
export const useInView = (ref: RefObject<Element | null>, threshold = 0.35) => {
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const element = ref.current;

    if (!element || seen) return;

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) setSeen(true);
      },
      { threshold },
    );

    observer.observe(element);

    return () => observer.disconnect();
  }, [ref, seen, threshold]);

  return seen;
};
