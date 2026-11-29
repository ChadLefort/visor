import { useEffect, useRef, useState } from 'react';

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
