import { useEffect, useState } from 'react';
import type { RefObject } from 'react';

export const useInView = (ref: RefObject<Element | null>, threshold = 0.35) => {
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const element = ref.current;

    if (!element || seen) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) setSeen(true);
      },
      { threshold },
    );

    observer.observe(element);

    return () => observer.disconnect();
  }, [ref, seen, threshold]);

  return seen;
};
